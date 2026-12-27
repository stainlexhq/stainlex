import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { IStainlessRepoOptions } from '../../../../test/support/interfaces/i-stainless-repo-options.js';
import { convertToStainlessLayout } from '../../../../test/support/stainless-layout-of-acme.mjs';
import { buildStainlessRepository } from '../../../../test/support/stainless-repo-builder.mjs';
import { createStainlexCore } from '../core.module.js';
import type { IMigrateExportCheckRequest } from '../interfaces/i-migrate-export-check-request.js';
import type { IMigrateOutcome } from '../interfaces/i-migrate-outcome.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** `migrate --check-export` through the real composition root, on a copy of the acme fixture and a scripted mirror. */
/** The fixture's one finding of its own: the preview is linted as `init` lints it (M19 design §3.2). */
const unboundEndpointNote: unknown = expect.objectContaining({
  code: 'Endpoint/NotConfigured',
  severity: DiagnosticSeverity.note,
});

describe('migrate --check-export', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-migrate-export-'));
  const projectDirectory = join(temporaryRoot, 'project');
  let repositoryCount = 0;

  beforeAll(() => {
    cpSync(fixtureDirectory, projectDirectory, { recursive: true });
    convertToStainlessLayout(projectDirectory);
    writeFileSync(join(projectDirectory, 'openapi.with-transforms.yml'), 'openapi: 3.1.0\n');
    writeFileSync(join(projectDirectory, 'builds.json'), '[]\n');
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /** Builds a mirror from the options and asks for the export check over it. */
  function exportOf(options: Partial<IStainlessRepoOptions>): IMigrateExportCheckRequest {
    repositoryCount += 1;
    const { mirrorPath } = buildStainlessRepository(
      temporaryRoot,
      `sdk-${String(repositoryCount)}`,
      options,
    );
    return {
      repositoryPaths: [mirrorPath],
      configRepositoryPath: null,
      transformedSpecPath: 'openapi.with-transforms.yml',
      buildRecordPath: 'builds.json',
    };
  }

  async function migrate(exportCheck: IMigrateExportCheckRequest | null): Promise<IMigrateOutcome> {
    return createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    }).migrate({
      startDirectory: projectDirectory,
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
      exportCheck,
    });
  }

  it('passes a complete export and lists the five manual items as next steps', async () => {
    const outcome = await migrate(exportOf({}));

    expect(outcome.isFailing).toBe(false);
    expect(outcome.report.findings.map(({ code }) => code)).not.toContain(
      'Migration/ExportIncomplete',
    );
    const manualItems = outcome.report.nextSteps.map(
      (step) => /^Manual, not verified: (X\d+)\./u.exec(step)?.[1],
    );
    expect(manualItems.filter((item) => item !== undefined)).toEqual([
      'X4',
      'X8',
      'X9',
      'X10',
      'X11',
    ]);
    expect(outcome.markdown).toContain('Manual, not verified: X4.');
  });

  it('fails on an X7 Error and an Adoption/GeneratedNotIntegrated Fatal', async () => {
    const outcome = await migrate(exportOf({ unintegratedCommitCount: 1 }));

    expect(outcome.isFailing).toBe(true);
    expect(outcome.report.findings).toEqual([
      expect.objectContaining({
        code: 'Adoption/GeneratedNotIntegrated',
        severity: DiagnosticSeverity.fatal,
      }),
      expect.objectContaining({
        code: 'Migration/ExportIncomplete',
        severity: DiagnosticSeverity.error,
        message: expect.stringContaining('X7 (conflict PRs)') as string,
      }),
      unboundEndpointNote,
    ]);
    expect(outcome.report.result).toMatchObject({ errorCount: 2, isFailing: true });
  });

  it('warns on a missing X3 without failing, and names paths relative to the workspace', async () => {
    const outcome = await migrate({
      ...exportOf({}),
      transformedSpecPath: null,
      repositoryPaths: [],
    });

    expect(outcome.isFailing).toBe(false);
    expect(outcome.report.findings).toEqual([
      expect.objectContaining({
        code: 'Migration/ExportIncomplete',
        severity: DiagnosticSeverity.warning,
        message: 'X3 (transformed spec): not in the export.',
      }),
      unboundEndpointNote,
    ]);
  });

  it('reads no export without --check-export', async () => {
    const outcome = await migrate(null);

    expect(outcome.report.findings).toEqual([unboundEndpointNote]);
    expect(outcome.report.nextSteps.join('\n')).not.toContain('Manual, not verified');
  });
});
