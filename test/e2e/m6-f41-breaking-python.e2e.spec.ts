import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

import { EnvService } from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ExitCode } from '../../apps/cli/src/enums/exit-code.enum.js';
import type { IDiffJsonReport } from '../../packages/core/src/index.js';
import { PYTHON_VERSION } from '../../tools/seed-python-wheelhouse.mjs';
import { planPyrightSeed } from '../../tools/seed-pyright.mjs';
import { replaceOnce } from '../support/replace-once.mjs';
import {
  copyFixture,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runCli,
  testTimeoutMs,
} from './e2e-support.js';
import type { IF38DiffRun } from './interfaces/i-f38-diff-run.js';
import { git } from './m6-f38-release-support.js';
import { createBareVenv } from './python-typecheck-support.js';

/**
 * `stainlex diff --breaking HEAD HEAD` on a Python SDK, through the built CLI and its real wiring
 * (U2, after hotfix task 1301): base and head are the same revision, so nothing may break.
 *
 * - The spec and config repository is `test/fixtures/acme/m0` with its one target made Python and
 *   committed to `main`. No `--sdk-repo`: the baseline is the base build's own generated tests.
 * - pyright is the seeded one (`pnpm seed:pyright`) unless the caller set `STAINLEX_TOOLCHAIN_PYRIGHT`.
 *   A bare venv of the seeded Python (`pnpm seed:python`), with no package installed, is put first
 *   on `PATH`, so pyright resolves none of the generated tests' third-party imports (pytest, respx)
 *   on any machine: the head always fails those tests, the base fails them alike, and the shared
 *   failures are no break. Before the U2 fix the base was never checked, so the run exited 1.
 * - The CLI's wiring builds a check-config builder for every target with a writer, Python's included
 *   (it builds no files), which is why the unit specs' `null` builders never showed the case.
 *
 * Nothing reaches the network (P8).
 */

const scratchRoot = resolveSuiteScratchRoot('m6-f41-breaking-python');
const specRepositoryFixture = join(repositoryRoot, 'test/fixtures/acme/m0');

describe('F41 diff --breaking HEAD HEAD on Python (U2)', () => {
  let run: IF38DiffRun;

  beforeAll(async () => {
    const specRepository = copyFixture(specRepositoryFixture, join(scratchRoot, 'spec'));
    const configPath = join(specRepository, 'stainless.yml');
    writeFileSync(
      configPath,
      replaceOnce(
        readFileSync(configPath, 'utf8'),
        'typescript: { package_name: acme }',
        'python: { package_name: acme }',
      ),
    );
    writeFileSync(
      join(specRepository, '.stainless', 'workspace.json'),
      JSON.stringify({
        openapi_spec: '../openapi.yml',
        stainless_config: '../stainless.yml',
        targets: { python: { output_path: '../out/python' } },
      }),
    );
    git(specRepository, ['init', '--quiet', '--initial-branch=main']);
    git(specRepository, ['add', '--all']);
    git(specRepository, ['commit', '--quiet', '-m', 'baseline']);
    const environment = new EnvService().resolveProcessEnvironment();
    const pyright =
      environment.STAINLEX_TOOLCHAIN_PYRIGHT ?? planPyrightSeed(repositoryRoot).entryPath;
    const bareChecker = await createBareVenv(scratchRoot, PYTHON_VERSION);
    const outcome = await runCli(
      specRepository,
      ['diff', 'HEAD', 'HEAD', '--breaking', '--format', 'json'],
      testTimeoutMs,
      {
        STAINLEX_TOOLCHAIN_PYRIGHT: pyright,
        PATH: `${dirname(bareChecker)}${delimiter}${environment.PATH ?? ''}`,
      },
    );
    run = { exitCode: outcome.exitCode, report: JSON.parse(outcome.stdout) as IDiffJsonReport };
  }, testTimeoutMs);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it("u2-head-head-python: exits 0 with no break, after checking the base build's own generated tests", () => {
    const { report } = run;

    expect(report.diagnostics.filter(({ code }) => code.startsWith('Breaking/'))).toEqual([]);
    expect(run.exitCode).toBe(ExitCode.success);
    expect(report.isFailing).toBe(false);
    expect(report.targets).toEqual([{ target: 'python', changes: [] }]);
    expect(
      report.baselines.map(({ target, checkedFiles }) => [target, checkedFiles.length > 0]),
    ).toEqual([['python', true]]);
  });
});
