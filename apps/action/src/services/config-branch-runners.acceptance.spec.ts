import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  createStainlexCore,
  EnvService,
} from '@stainlex/core';
import { createDiagnosticsModule } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GithubFakeClient } from '../../../../test/support/github-fake-client.mjs';
import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import type { IScriptedGithubApi } from '../../../../test/support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../../../../test/support/scripted-github-api.mjs';
import { createBuildModeRunner, createMergeModeRunner } from '../action.module.js';
import { eventPathVariable } from '../constants/build-mode.constant.js';
import { apiUrlVariable, repositoryVariable } from '../constants/sync-mode.constant.js';
import { ActionExitCode } from '../enums/action-exit-code.enum.js';
import { ActionMode } from '../enums/action-mode.enum.js';
import { ActionInputService } from './action-input.service.js';
import { ActionProgramService } from './action-program.service.js';
import { CapturingActionReporter } from './action-reporter.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** The config branch the build mode builds and the merge mode merges. */
const configBranch = 'preview/feature-x';

/** A custom file a person adds to the config branch between the two runs. */
const featureFile = 'src/lib/feature.ts';

/**
 * A config branch across two CI runners (F40, F37, D123): `build` on one runner, a person's commit on
 * the branch, then `merge` on another. Each runner is a clone of the API repository with a clone of the
 * SDK repository at its output path, made afresh and deleted after its run, so only the local bare SDK
 * repository carries anything from one to the other. The builds run `tsc`: a `unit-process` spec.
 */
describe('a config branch built on one runner and merged on another', { timeout: 360_000 }, () => {
  const fake = new GithubFakeClient();
  let api: IScriptedGithubApi;
  let root: string;
  let apiRepository: string;
  let sdkRemote: string;
  let reporter: CapturingActionReporter;

  /** Runs git in an isolated environment, so no inherited `GIT_*` variable reaches it. */
  function git(cwd: string, args: readonly string[]): string {
    const child = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
      cwd,
      encoding: 'utf8',
      env: new EnvService().resolveIsolatedEnvironment({
        GIT_AUTHOR_NAME: 'spec',
        GIT_AUTHOR_EMAIL: 'spec@example.invalid',
        GIT_COMMITTER_NAME: 'spec',
        GIT_COMMITTER_EMAIL: 'spec@example.invalid',
      }),
    });
    expect(child.status, `git ${args.join(' ')}: ${child.stderr}`).toBe(0);
    return child.stdout.trim();
  }

  /** Every branch of the SDK repository with its tip. */
  const listSdkBranches = (): string[] =>
    git(sdkRemote, ['for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads']).split(
      '\n',
    );

  /**
   * Runs one mode on a fresh runner, which is deleted afterwards.
   *
   * @param mode - `build` or `merge`.
   * @param inputs - the workflow's inputs, as `INPUT_*`.
   * @returns the action's exit code.
   */
  async function runOnFreshRunner(
    mode: ActionMode.build | ActionMode.merge,
    inputs: Readonly<Record<string, string>>,
  ): Promise<ActionExitCode> {
    const runner = mkdtempSync(join(root, 'runner-'));
    const workspace = join(runner, 'api');
    git(runner, ['clone', '--quiet', apiRepository, workspace]);
    git(runner, ['clone', '--quiet', sdkRemote, join(workspace, 'out', 'typescript')]);
    const core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });
    const skippingCore = {
      build: (request: Parameters<typeof core.build>[0]): ReturnType<typeof core.build> =>
        core.build({ ...request, isTestStepSkipped: true }),
      diff: core.diff.bind(core),
      init: core.init.bind(core),
    };
    const inputService = new ActionInputService();
    const modeRunner =
      mode === ActionMode.build
        ? createBuildModeRunner(
            skippingCore,
            inputService,
            workspace,
            new ChildProcessService(new EnvService(), childProcessKillGraceMs),
          )
        : createMergeModeRunner(skippingCore, inputService, workspace);
    const program = new ActionProgramService(
      inputService,
      createDiagnosticsModule(),
      reporter,
      new Map([[mode, modeRunner]]),
    );
    const eventPath = join(runner, 'event.json');
    const mergeCommit = git(workspace, ['rev-parse', 'HEAD']);
    writeFileSync(
      eventPath,
      JSON.stringify({ pull_request: { number: 7, merged: true, merge_commit_sha: mergeCommit } }),
    );
    const exitCode = await program.run(join('/action', 'dist', mode, 'index.mjs'), {
      [eventPathVariable]: eventPath,
      [repositoryVariable]: 'o/r',
      [apiUrlVariable]: api.origin,
      INPUT_GITHUB_TOKEN: 'token',
      ...inputs,
    });
    rmSync(runner, { recursive: true, force: true });
    return exitCode;
  }

  /** Commits custom code on the config branch from a clone of its own, as a person does. */
  function addCustomCode(): void {
    const person = join(root, 'person');
    git(root, ['clone', '--quiet', '--branch', configBranch, sdkRemote, person]);
    mkdirSync(join(person, 'src', 'lib'), { recursive: true });
    writeFileSync(join(person, featureFile), 'export const feature = 1;\n');
    git(person, ['add', '--all']);
    git(person, ['commit', '--quiet', '-m', 'custom code of the feature']);
    git(person, ['push', '--quiet', 'origin', configBranch]);
  }

  /** Creates the API repository: a base commit, and a second one on top. */
  function createApiRepository(): void {
    apiRepository = join(root, 'api');
    cpSync(fixtureDirectory, apiRepository, { recursive: true });
    const configPath = join(apiRepository, 'stainlex.yml');
    writeFileSync(
      configPath,
      replaceOnce(
        readFileSync(configPath, 'utf8'),
        'typescript: { package_name: acme }',
        'typescript: { package_name: acme, production_repo: acme/acme-sdk#main }',
      ),
    );
    writeFileSync(join(apiRepository, '.gitignore'), 'out/\n');
    git(apiRepository, ['init', '--quiet', '--initial-branch=main']);
    git(apiRepository, ['add', '--all']);
    git(apiRepository, ['commit', '--quiet', '-m', 'base']);
    writeFileSync(join(apiRepository, 'README.md'), '# the API\n');
    git(apiRepository, ['add', '--all']);
    git(apiRepository, ['commit', '--quiet', '-m', 'Merge pull request #7']);
  }

  /** Creates the bare SDK repository, which refuses every push that is not a fast-forward. */
  function createSdkRepository(): void {
    sdkRemote = join(root, 'remotes', 'acme', 'acme-sdk.git');
    mkdirSync(sdkRemote, { recursive: true });
    git(sdkRemote, ['init', '--quiet', '--bare', '--initial-branch=main']);
    git(sdkRemote, ['config', 'receive.denyNonFastForwards', 'true']);
    const seed = join(root, 'seed');
    git(root, ['clone', '--quiet', sdkRemote, seed]);
    writeFileSync(join(seed, 'README.md'), '# acme\n');
    git(seed, ['add', '--all']);
    git(seed, ['commit', '--quiet', '-m', 'first']);
    git(seed, ['push', '--quiet', 'origin', 'HEAD:refs/heads/main', 'HEAD:refs/heads/generated']);
    writeFileSync(join(seed, 'custom.ts'), 'export const custom = 1;\n');
    git(seed, ['add', '--all']);
    git(seed, ['commit', '--quiet', '-m', 'custom code']);
    git(seed, ['push', '--quiet', 'origin', 'HEAD:refs/heads/next']);
  }

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-config-branch-runners-'));
    createApiRepository();
    createSdkRepository();
    api = await startScriptedGithubApi();
    fake.api = api;
    reporter = new CapturingActionReporter();
    // Two repositories take some twenty git processes, more than the 10 s default on a busy machine.
  }, 60_000);

  afterEach(async () => {
    await fake.stop();
    rmSync(root, { recursive: true, force: true });
  });

  it('with push_config_branch, the merge on a fresh runner copies the custom code onto next', async () => {
    const before = listSdkBranches();

    const built = await runOnFreshRunner(ActionMode.build, {
      INPUT_BRANCH: configBranch,
      INPUT_PUSH_CONFIG_BRANCH: 'true',
    });

    expect(built, reporter.stderr).toBe(ActionExitCode.success);
    const pushed = listSdkBranches().filter((line) => !before.includes(line));
    expect(pushed.map((line) => line.split(' ')[0])).toEqual([
      `codegen/${configBranch}`,
      `integrated/${configBranch}`,
      configBranch,
    ]);
    expect(listSdkBranches()).toEqual(expect.arrayContaining(before));

    addCustomCode();
    const merged = await runOnFreshRunner(ActionMode.merge, { INPUT_MERGE_BRANCH: configBranch });

    expect(merged, reporter.stderr).toBe(ActionExitCode.success);
    expect(git(sdkRemote, ['show', `next:${featureFile}`])).toBe('export const feature = 1;');
    expect(git(sdkRemote, ['show', 'next:custom.ts'])).toBe('export const custom = 1;');
    expect(
      git(sdkRemote, [
        'log',
        '-1',
        '--format=%(trailers:key=Stainlex-Config-Branch-Commit,valueonly)',
        'next',
      ]),
    ).toBe(`${configBranch} ${git(sdkRemote, ['rev-parse', configBranch])}`);
  });

  it('without it, the build pushes nothing, as D123 says, and the merge names what is missing', async () => {
    const before = listSdkBranches();

    const built = await runOnFreshRunner(ActionMode.build, { INPUT_BRANCH: configBranch });

    expect(built, reporter.stderr).toBe(ActionExitCode.success);
    expect(listSdkBranches()).toEqual(before);

    const merged = await runOnFreshRunner(ActionMode.merge, { INPUT_MERGE_BRANCH: configBranch });

    expect(merged).toBe(ActionExitCode.failed);
    expect(reporter.stdout + reporter.stderr).toContain('it has not been built yet');
  });
});
