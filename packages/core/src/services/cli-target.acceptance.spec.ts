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
const cliTargetLine = '  cli: { binary_name: acme, production_repo: acme/acme-cli }\n';

/**
 * The registered CLI target (M8 task 713, from M10 task 790's test; shipped by task 831): `targets.cli`
 * needs `targets.go`, and is built beside it. Builds run through the real composition root with the
 * write stage stubbed, so nothing is written.
 */
describe('the cli target (M10 task 831)', () => {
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
    const configPath = join(directory, 'stainlex.yml');
    writeFileSync(configPath, `${readFileSync(configPath, 'utf8')}${targetLines}`);
    stubTargetWrites();
    return (await core.build(createAcmeBuildRequest(directory))).diagnostics;
  }

  it.each([
    ['without a go target', cliTargetLine],
    [
      'with a go target that is skipped',
      `  go: { skip: true }
${cliTargetLine}`,
    ],
  ])('refuses a cli target %s, with that one error and no inspection (R88)', async (_, lines) => {
    const inspect = vi.spyOn(CliWriter.prototype, 'inspect');
    const diagnostics = await buildWithTargets(lines);
    expect(
      diagnostics
        .filter(({ severity }) => severity === DiagnosticSeverity.error)
        .map(({ code, message }) => ({ code, message })),
    ).toEqual([
      {
        code: 'Config/TargetDependencyMissing',
        message: 'targets.cli needs the go target, which is not enabled.',
      },
    ]);
    expect(inspect).not.toHaveBeenCalled();
  });

  it('builds a cli target beside its go target, with no key it does not honour (task 831)', async () => {
    const inspect = vi.spyOn(CliWriter.prototype, 'inspect');
    const diagnostics = await buildWithTargets(`${goTargetLine}${cliTargetLine}`);
    expect(diagnostics.filter(({ severity }) => severity === DiagnosticSeverity.error)).toEqual([]);
    expect(diagnostics.filter(({ code }) => code === 'Config/NotYetHonoured')).toEqual([]);
    expect(inspect).toHaveBeenCalled();
  });
});
