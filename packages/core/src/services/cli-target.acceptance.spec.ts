import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { CliWriter } from '@stainlex/target-cli';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { createAcmeBuildRequest, stubTargetWrites } from './acme-model.spec-support.js';

/** The acme M0 fixture: one resource, one model, two methods, the TypeScript target alone. */
const acmeDirectory = fileURLToPath(new URL('../../../../test/fixtures/acme/m0/', import.meta.url));

/** The Go target, with the module path the acme fixture does not set. */
const goTargetLine =
  '  go: { package_name: acme, options: { go_module_path_override: example.invalid/acme } }\n';

/** The CLI target. */
const cliTargetLine = '  cli: { binary_name: acme }\n';

/**
 * The CLI target registered as a preview (M8 task 713, from M10 task 790's test): `targets.cli`
 * needs `targets.go`, and stays one Warning, not built, until M10 ships it. Builds run through the
 * real composition root with the write stage stubbed, so nothing is written.
 */
describe('the cli target while preview (M8 task 713)', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-cli-target-'));
  let counter = 0;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Builds a copy of the acme fixture with extra target lines, the write stage stubbed.
   *
   * @param targetLines - the lines appended under `targets:`.
   * @returns the build's diagnostics.
   */
  async function buildWithTargets(targetLines: string): Promise<readonly IDiagnostic[]> {
    counter += 1;
    const directory = join(temporaryRoot, `acme-${String(counter)}`);
    cpSync(acmeDirectory, directory, { recursive: true });
    const configPath = join(directory, 'stainless.yml');
    writeFileSync(configPath, `${readFileSync(configPath, 'utf8')}${targetLines}`);
    stubTargetWrites();
    return (await core.build(createAcmeBuildRequest(directory))).diagnostics;
  }

  it('refuses a cli target without a go target', async () => {
    const diagnostics = await buildWithTargets(cliTargetLine);
    expect(
      diagnostics
        .filter(({ code }) => code === 'Config/TargetDependencyMissing')
        .map(({ severity, message }) => ({ severity, message })),
    ).toEqual([
      {
        severity: DiagnosticSeverity.error,
        message: 'targets.cli needs the go target, which is not enabled.',
      },
    ]);
  });

  it('keeps targets.cli a Warning that skips while preview', async () => {
    const inspect = vi.spyOn(CliWriter.prototype, 'inspect');
    const diagnostics = await buildWithTargets(`${goTargetLine}${cliTargetLine}`);
    expect(
      diagnostics
        .filter(
          ({ code, location }) =>
            code === 'Config/NotYetHonoured' && location.config?.keyPath === 'targets.cli',
        )
        .map(({ severity }) => severity),
    ).toEqual([DiagnosticSeverity.warning]);
    expect(diagnostics.filter(({ code }) => code === 'Config/TargetDependencyMissing')).toEqual([]);
    expect(inspect).not.toHaveBeenCalled();
  });
});
