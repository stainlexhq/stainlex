import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { env } from 'node:process';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ExitCode } from '../../apps/cli/src/enums/exit-code.enum.js';
import type { IDiffJsonReport } from '../../packages/core/src/index.js';
import {
  addOptionalParameter,
  renameMethodByExtension,
  renameModel,
  unbindRetrieveMethod,
} from '../support/spec-edits.mjs';
import { repositoryRoot, resolveSuiteScratchRoot, runCli, testTimeoutMs } from './e2e-support.js';

/**
 * F41 acceptance 1, 2, 4 and 5 on the TypeScript target, end to end (M6 task 546): the built
 * `stainlex diff --breaking --sdk-repo` runs against local git repositories made from fixtures.
 *
 * - The spec and config repository is `test/fixtures/acme/m0` with one edit in the working tree.
 * - The SDK repository is `test/fixtures/breaking/sdk-repo`, whose baseline test names the model
 *   type `Acme.Account`. The generated tests never name a model type, so without that test only the
 *   surface diff sees a model renamed.
 * - Both repositories are committed with a fixed identity and date, so the baseline revision the
 *   result prints is the same on every machine and run.
 *
 * To regenerate `test/fixtures/breaking/diff-result.golden.json` after an intended output change,
 * run the rename scenario by hand and save its `--format json` output.
 */

const scratchRoot = resolveSuiteScratchRoot('m6-f41-breaking');
const specRepositoryFixture = join(repositoryRoot, 'test/fixtures/acme/m0');
const sdkRepositoryFixture = join(repositoryRoot, 'test/fixtures/breaking/sdk-repo');
const goldenPath = join(repositoryRoot, 'test/fixtures/breaking/diff-result.golden.json');

/** The identity and instant every fixture commit gets, so its SHA is reproducible. */
const fixedCommitEnvironment: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'stainlex fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_NAME: 'stainlex fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
};

/** Every break the rename causes, acknowledged with a reason. */
const acknowledgeRename = `diagnostics:
  ignored:
    Breaking/SurfaceChanged:
      - { location: 'typescript:Acme.Accounts#create', reason: renamed on purpose }
      - { location: 'typescript:Acme.Accounts#retrieve', reason: renamed on purpose }
      - { location: 'typescript:Acme.Accounts.Customer', reason: renamed on purpose }
      - { location: 'typescript:Acme.Customer', reason: renamed on purpose }
      - { location: 'typescript:Acme.accounts.create', reason: renamed on purpose }
      - { location: 'typescript:Acme.accounts.retrieve', reason: renamed on purpose }
    Breaking/BaselineTestFailed:
      - { reason: renamed on purpose }
`;

/** One `stainlex diff` run: how it ended, its raw bytes and its parsed result. */
interface IDiffRun {
  exitCode: number | null;
  stdout: string;
  report: IDiffJsonReport;
}

describe('F41 acceptance on TypeScript', () => {
  let renameRun: IDiffRun;
  let renameAgainRun: IDiffRun;
  let optionalParameterRun: IDiffRun;
  let acknowledgedRun: IDiffRun;
  let methodRenameRun: IDiffRun;
  let counter = 0;

  /**
   * Runs git in a directory with the fixed commit identity and none of the variables a git hook
   * exports.
   *
   * @param directory - where it runs.
   * @param args - the arguments.
   * @throws Error when git fails.
   */
  function git(directory: string, args: readonly string[]): void {
    const inherited = Object.fromEntries(
      Object.entries(env).filter(([name]) => !name.startsWith('GIT_')),
    );
    const result = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
      cwd: directory,
      env: { ...inherited, ...fixedCommitEnvironment },
      encoding: 'utf8',
    });
    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    }
  }

  /**
   * Copies a fixture into a fresh directory and commits it to `main`.
   *
   * @param fixture - the fixture directory.
   * @param name - the repository's directory name under the scratch root.
   * @returns the repository's directory.
   */
  function commitFixture(fixture: string, name: string): string {
    const directory = join(scratchRoot, name);
    cpSync(fixture, directory, { recursive: true });
    git(directory, ['init', '-b', 'main']);
    git(directory, ['add', '-A']);
    git(directory, ['commit', '-m', 'baseline']);
    return directory;
  }

  /**
   * Runs `diff main --breaking --sdk-repo --format json` over fresh repositories: the spec repository
   * with the head's edits left in its working tree, and the SDK repository.
   *
   * @param edits - the head's edit to each file of the spec repository, by path.
   * @param directoryName - the scratch directory for this run's two repositories.
   * @returns the run.
   */
  async function runDiff(
    edits: Readonly<Record<string, (text: string) => string>>,
    directoryName: string,
  ): Promise<IDiffRun> {
    counter += 1;
    const name = `${directoryName}-${String(counter)}`;
    const specRepository = commitFixture(specRepositoryFixture, `${name}/spec`);
    const sdkRepository = commitFixture(sdkRepositoryFixture, `${name}/sdk`);
    for (const [path, edit] of Object.entries(edits)) {
      const file = join(specRepository, path);
      writeFileSync(file, edit(readFileSync(file, 'utf8')));
    }
    const outcome = await runCli(specRepository, [
      'diff',
      'main',
      '--breaking',
      '--sdk-repo',
      sdkRepository,
      '--format',
      'json',
    ]);
    return {
      exitCode: outcome.exitCode,
      stdout: outcome.stdout,
      report: JSON.parse(outcome.stdout) as IDiffJsonReport,
    };
  }

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    renameRun = await runDiff({ 'stainlex.yml': renameModel }, 'rename');
    renameAgainRun = await runDiff({ 'stainlex.yml': renameModel }, 'a-longer-directory-name');
    optionalParameterRun = await runDiff({ 'openapi.yml': addOptionalParameter }, 'optional');
    acknowledgedRun = await runDiff(
      { 'stainlex.yml': (text) => `${renameModel(text)}${acknowledgeRename}` },
      'acknowledged',
    );
    methodRenameRun = await runDiff(
      { 'stainlex.yml': unbindRetrieveMethod, 'openapi.yml': renameMethodByExtension },
      'method-rename',
    );
  }, testTimeoutMs * 5);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it('f41-acceptance-1: a renamed model is caught by the surface diff and by the baseline compile check', () => {
    const { report } = renameRun;
    const surfaceBreaks = report.diagnostics.filter(
      ({ code }) => code === 'Breaking/SurfaceChanged',
    );
    const baselineFailures = report.diagnostics.filter(
      ({ code }) => code === 'Breaking/BaselineTestFailed',
    );

    expect(renameRun.exitCode).toBe(ExitCode.failed);
    expect(report.isFailing).toBe(true);
    expect(report.targets[0]?.changes).toContainEqual({
      kind: 'renamed',
      path: 'Acme.Customer',
      renamedFrom: 'Acme.Account',
      verdict: 'breaking',
    });
    expect(surfaceBreaks.map(({ message }) => message)).toContain(
      "The typescript SDK's Acme.Account was renamed to Acme.Customer, which breaks code written against the baseline.",
    );
    expect(baselineFailures).toHaveLength(1);
    expect(baselineFailures[0]?.message).toContain(
      'The baseline test tests/models.test.ts (symbol Account) no longer type-checks against the new output',
    );
    expect(report.baselines.map(({ checkedFiles }) => checkedFiles)).toEqual([
      ['tests/models.test.ts'],
    ]);
  });

  it('output-parity-criterion-2: a method renamed through x-stainless-method is caught by the surface diff', () => {
    const { report } = methodRenameRun;

    expect(methodRenameRun.exitCode).toBe(ExitCode.failed);
    expect(report.isFailing).toBe(true);
    expect(report.targets[0]?.changes).toEqual([
      {
        kind: 'renamed',
        path: 'Acme.Accounts#fetch',
        renamedFrom: 'Acme.Accounts#retrieve',
        verdict: 'breaking',
      },
      {
        kind: 'renamed',
        path: 'Acme.accounts.fetch',
        renamedFrom: 'Acme.accounts.retrieve',
        verdict: 'breaking',
      },
    ]);
    expect(report.modelDiff.addedMethods).toEqual([
      { methodKey: 'accounts.fetch', configKeyPath: null },
    ]);
    expect(report.modelDiff.removedMethods).toEqual([
      { methodKey: 'accounts.retrieve', configKeyPath: 'resources.accounts.methods.retrieve' },
    ]);
    expect(report.diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        'Breaking/SurfaceChanged',
        "The typescript SDK's Acme.Accounts#retrieve was renamed to Acme.Accounts#fetch, which breaks code written against the baseline.",
      ],
      [
        'Breaking/SurfaceChanged',
        "The typescript SDK's Acme.accounts.retrieve was renamed to Acme.accounts.fetch, which breaks code written against the baseline.",
      ],
    ]);
  });

  it('f41-acceptance-2: a new optional parameter is additive and raises no diagnostic', () => {
    const { report } = optionalParameterRun;

    expect(optionalParameterRun.exitCode).toBe(ExitCode.success);
    expect(report.isFailing).toBe(false);
    expect(report.diagnostics).toEqual([]);
    expect(report.acknowledged).toEqual([]);
    expect(report.targets.flatMap(({ changes }) => changes)).toEqual([
      {
        kind: 'added',
        path: 'Acme.AccountCreateParams#note',
        renamedFrom: null,
        verdict: 'additive',
      },
    ]);
    expect(report.baselines.map(({ checkedFiles }) => checkedFiles)).toEqual([
      ['tests/models.test.ts'],
    ]);
  });

  it('f41-acceptance-4: two independent runs print the same bytes, the committed golden result', () => {
    const golden = readFileSync(goldenPath, 'utf8');

    expect(renameRun.stdout).toBe(golden);
    expect(renameAgainRun.stdout).toBe(golden);
    expect(golden).not.toContain('stainlex-baseline-');
    expect(golden).not.toContain('stainlex-diff-');
    expect(golden).not.toContain(scratchRoot.replaceAll('\\', '/'));
    expect(golden).not.toContain(JSON.stringify(scratchRoot).slice(1, -1));
    expect(golden.endsWith('\n')).toBe(true);
    expect(golden).not.toContain('\r');
  });

  it('f41-acceptance-5: an acknowledged break does not fail the check and is listed with its reason', () => {
    const { report } = acknowledgedRun;

    expect(acknowledgedRun.exitCode).toBe(ExitCode.success);
    expect(report.isFailing).toBe(false);
    expect(report.diagnostics).toEqual([]);
    expect(report.acknowledged.map(({ diagnostic }) => diagnostic.code).sort()).toEqual([
      'Breaking/BaselineTestFailed',
      'Breaking/SurfaceChanged',
      'Breaking/SurfaceChanged',
      'Breaking/SurfaceChanged',
      'Breaking/SurfaceChanged',
      'Breaking/SurfaceChanged',
      'Breaking/SurfaceChanged',
    ]);
    expect(report.acknowledged.every(({ reason }) => reason === 'renamed on purpose')).toBe(true);
  });
});
