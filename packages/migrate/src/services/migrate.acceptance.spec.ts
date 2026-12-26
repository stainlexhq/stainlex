import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity, FailOnThreshold } from '@stainlex/diagnostics';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { createStainlexCore } from '../../../core/src/index.js';
import { MigrationKeyStatus } from '../enums/migration-key-status.enum.js';
import type { IMigrationReport } from '../interfaces/i-migration-report.js';
import type { IRealConfigIndex, IRealConfigIndexEntry } from '../interfaces/i-real-config-index.js';

const realDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/config/real/', import.meta.url),
);
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
/** The real configs ship without their specs; every run reads this stand-in, so only config findings are compared. */
const specFixture = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/openapi.yml', import.meta.url),
);

/** The key an import adds to a `targets.cli` it cannot build yet. */
const cliSkipKey = 'targets.cli.skip';

/** Sums the per-status counts of one section of a report. */
function sumStatuses(statuses: IMigrationReport['summary']['keyStatuses']): number {
  return statuses.reduce((total, { count }) => total + count, 0);
}

/** Writes one path segment the way a key path does: bare, or quoted when it holds `.`, `[`, `]` or `"`. */
function toSegment(name: string): string {
  return /[.[\]"]/u.test(name) ? `["${name.replaceAll('"', '\\"')}"]` : name;
}

/**
 * Lists every key path of a parsed config, depth first in source order, without the classifier or
 * the position index: an independent walk of the plain values, to compare the report against.
 */
function walkKeyPaths(value: unknown, prefix: string): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => [
      `${prefix}[${String(index)}]`,
      ...walkKeyPaths(item, `${prefix}[${String(index)}]`),
    ]);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([name, child]) => {
      const segment = toSegment(name);
      const joiner = prefix === '' || segment.startsWith('[') ? '' : '.';
      const path = `${prefix}${joiner}${segment}`;
      return [path, ...walkKeyPaths(child, path)];
    });
  }
  return [];
}

/** F46 acceptance 1 (compatibility mode §6): `stainlex migrate` over every real public config. */
describe('F46 acceptance 1', () => {
  const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-f46-'));

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  /** Runs `migrate` through the real composition root on a copy of one real config. */
  async function reportOver(name: string): Promise<IMigrationReport> {
    const directory = join(scratchRoot, name);
    cpSync(join(realDirectory, name), directory, { recursive: true });
    cpSync(specFixture, join(directory, 'openapi.yml'));
    const outcome = await createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    }).migrate({
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      isWrite: false,
      from: null,
      apiName: null,
      targets: [],
      org: null,
      isDirtyAllowed: false,
      exportCheck: null,
    });
    return outcome.report;
  }

  /**
   * Builds one real config over its pinned spec through the real composition root.
   *
   * @returns the findings of Error or Fatal severity, as `code key` strings.
   */
  async function listBuildErrors(entry: IRealConfigIndexEntry): Promise<string[]> {
    const directory = join(scratchRoot, `build-${entry.name}`);
    cpSync(join(realDirectory, entry.name), directory, { recursive: true });
    cpSync(join(repositoryRoot, entry.spec ?? ''), join(directory, 'openapi.yml'));
    const outcome = await createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    }).build({
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.error,
      isTestStepSkipped: true,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
      scratchOutputRoot: join(directory, 'out'),
    });
    return outcome.diagnostics
      .filter(({ severity }) =>
        [DiagnosticSeverity.error, DiagnosticSeverity.fatal].includes(severity),
      )
      .map(({ code, location }) => `${code} ${location.config?.keyPath ?? ''}`);
  }

  it('f46-acceptance-1', async () => {
    const index = JSON.parse(
      readFileSync(join(realDirectory, 'index.json'), 'utf8'),
    ) as IRealConfigIndex;
    const indexedNames = index.configs.map(({ name }) => name);
    const directoryNames = readdirSync(realDirectory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    expect(directoryNames).toEqual(indexedNames);
    expect(new Set(indexedNames).size).toBe(indexedNames.length);

    for (const entry of index.configs) {
      const { name } = entry;
      const report = await reportOver(name);

      const walkedPaths = walkKeyPaths(
        parse(readFileSync(join(realDirectory, name, 'stainless.yml'), 'utf8')),
        '',
      );
      // An import turns off a CLI that cannot be built yet, with the one key it adds (R92).
      const isCliTurnedOff = !walkedPaths.includes(cliSkipKey);
      expect(
        report.keys.map(({ key }) => key).filter((key) => !(isCliTurnedOff && key === cliSkipKey)),
        name,
      ).toEqual(walkedPaths);
      expect(report.summary.keyCount, name).toBe(report.keys.length);
      expect(sumStatuses(report.summary.keyStatuses), name).toBe(report.summary.keyCount);
      expect(report.summary.extensionCount, name).toBe(report.extensions.length);
      expect(sumStatuses(report.summary.extensionStatuses), name).toBe(
        report.summary.extensionCount,
      );

      const isAllDocumented = !report.keys.some(
        ({ status }) => status === MigrationKeyStatus.undocumented,
      );
      expect(entry.spec !== undefined, `${name}: spec recorded iff all documented`).toBe(
        isAllDocumented,
      );
      if (entry.spec !== undefined && entry.spec !== 'unavailable') {
        const expectedErrors = (entry.expected ?? []).map(({ code, key }) => `${code} ${key}`);
        expect(await listBuildErrors(entry), name).toEqual(expectedErrors);
      }
    }
  }, 300_000);
});
