import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  createStainlexCore,
  EnvService,
  type IBuildOutcome,
  type IBuildRequest,
  type IDiffOutcome,
  type IDiffRequest,
  type IInitOutcome,
  type IInitRequest,
} from '@stainlex/core';
import {
  createDiagnosticsModule,
  DiagnosticCollector,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import {
  ConventionalCommitService,
  type IVersionRules,
  ReleaseConfigService,
  ReleaseJsonService,
  VersionRulesService,
} from '@stainlex/release';
import { GitCommitReaderService } from '@stainlex/repo';
import { YamlSourceService } from '@stainlex/source-positions';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { startScriptedGithubApi } from '../../../../test/support/scripted-github-api.mjs';
import { startScriptedGitlabApi } from '../../../../test/support/scripted-gitlab-api.mjs';
import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { eventPathVariable } from '../constants/build-mode.constant.js';
import {
  gitlabApiUrlVariable,
  gitlabProjectPathVariable,
} from '../constants/gitlab-ci.constant.js';
import {
  apiUrlVariable,
  repositoryVariable,
  tokenVariable,
} from '../constants/sync-mode.constant.js';
import { ActionExitCode } from '../enums/action-exit-code.enum.js';
import { ActionMode } from '../enums/action-mode.enum.js';
import { createBuildModeRunner } from '../action.module.js';
import { ActionInputService } from './action-input.service.js';
import { ActionProgramService } from './action-program.service.js';
import { CapturingActionReporter } from './action-reporter.spec-support.js';
import { releaseConfigText } from './release-mode.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

const buildEntry = join('/action', 'dist', ActionMode.build, 'index.mjs');

/**
 * Reads the version rules from the release-mode specs' release-please config (the observed
 * fields), as the release PR maps them: every changelog section that is not hidden releases.
 *
 * @returns the rules.
 */
function readReleaseRules(): IVersionRules {
  const config = new ReleaseConfigService(new ReleaseJsonService(), new YamlSourceService()).read(
    releaseConfigText,
    'release-please-config.json',
    new DiagnosticCollector(diagnosticCatalogue),
  );
  return {
    versioning: config.versioning,
    prerelease: config.prerelease,
    prereleaseType: null,
    bumpMinorPreMajor: config.bumpMinorPreMajor,
    bumpPatchForMinorPreMajor: config.bumpPatchForMinorPreMajor,
    changelogCommitTypes: config.changelogSections
      .filter(({ hidden }) => !hidden)
      .map(({ type }) => type),
  };
}

/**
 * Each test's limit: a push builds the SDK and, for its commit message, diffs the parent against the
 * checkout (two more builds and a compile check), which the 30 s default does not leave room for
 * when other suites run beside it.
 */
const integratingTestTimeoutMs = 120_000;

/** The method the pushed commit adds, as the SDK-model diff names it. */
const addedMethodKey = 'accounts.delete';

/**
 * The real pipeline with the SDK's test step skipped (as the CLI's own integrate spec does), which
 * counts how many builds and diffs it was asked for.
 */
class CountingCore {
  builds = 0;
  diffs = 0;

  private readonly core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });

  build(request: IBuildRequest): Promise<IBuildOutcome> {
    this.builds += 1;
    return this.core.build({ ...request, isTestStepSkipped: true });
  }

  diff(request: IDiffRequest): Promise<IDiffOutcome> {
    this.diffs += 1;
    return this.core.diff(request);
  }

  init(request: IInitRequest): Promise<IInitOutcome> {
    return this.core.init(request);
  }
}

/**
 * The action's build mode through the real pipeline: the acme fixture as the API repository, its
 * base commit then a pushed commit that adds `accounts.delete`, and its TypeScript output path a
 * local clone of a local bare repository. Every repository is temporary. One build runs `tsc`, so
 * the file is a `unit-process` spec.
 */
describe('the action build mode', { timeout: integratingTestTimeoutMs }, () => {
  let root: string;
  let workspace: string;
  let clone: string;
  let remote: string;
  let core: CountingCore;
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

  /**
   * Commits the fixture as the API repository's base, then a pushed commit on top that adds
   * `accounts.delete`, so the build diffs from the base to the checkout.
   */
  function commitApiHistory(): void {
    writeFileSync(join(workspace, '.gitignore'), 'out/\n');
    git(workspace, ['init', '--quiet', '--initial-branch=main']);
    git(workspace, ['add', '--all']);
    git(workspace, ['commit', '--quiet', '-m', 'base']);
    const specPath = join(workspace, 'openapi.yml');
    const deleteOperation = [
      '    delete:',
      '      operationId: deleteAccount',
      '      parameters:',
      '        - { name: account_id, in: path, required: true, schema: { type: string } }',
      '      responses:',
      "        '200':",
      '          description: The deleted account.',
      '          content:',
      '            application/json:',
      "              schema: { $ref: '#/components/schemas/Account' }",
      '  /accounts:',
    ].join('\n');
    writeFileSync(
      specPath,
      replaceOnce(readFileSync(specPath, 'utf8'), '  /accounts:\n', `${deleteOperation}\n`),
    );
    const configPath = join(workspace, 'stainlex.yml');
    writeFileSync(
      configPath,
      replaceOnce(
        readFileSync(configPath, 'utf8'),
        '      create: post /accounts\n',
        '      create: post /accounts\n      delete: delete /accounts/{account_id}\n',
      ),
    );
    git(workspace, ['commit', '--quiet', '--all', '-m', 'Add accounts.delete']);
  }

  /** Runs the action once, as a push whose head commit has this message started it. */
  async function runPush(
    message: string,
    forgeEnvironment: NodeJS.ProcessEnv = {},
  ): Promise<ActionExitCode> {
    const eventPath = join(root, 'event.json');
    writeFileSync(eventPath, JSON.stringify({ head_commit: { message } }));
    const diagnosticsModule = createDiagnosticsModule();
    reporter = new CapturingActionReporter();
    const program = new ActionProgramService(
      new ActionInputService(),
      diagnosticsModule,
      reporter,
      new Map([
        [
          ActionMode.build,
          createBuildModeRunner(
            core,
            new ActionInputService(),
            workspace,
            new ChildProcessService(new EnvService(), childProcessKillGraceMs),
          ),
        ],
      ]),
    );
    return program.run(buildEntry, { [eventPathVariable]: eventPath, ...forgeEnvironment });
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-action-build-spec-'));
    workspace = join(root, 'workspace');
    cpSync(fixtureDirectory, workspace, { recursive: true });
    const configPath = join(workspace, 'stainlex.yml');
    writeFileSync(
      configPath,
      replaceOnce(
        readFileSync(configPath, 'utf8'),
        'typescript: { package_name: acme }',
        'typescript: { package_name: acme, production_repo: acme/acme-sdk#main }',
      ),
    );
    commitApiHistory();
    remote = join(root, 'remotes', 'acme', 'acme-sdk.git');
    mkdirSync(remote, { recursive: true });
    git(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
    git(remote, ['config', 'receive.denyNonFastForwards', 'true']);
    clone = join(workspace, 'out', 'typescript');
    mkdirSync(clone, { recursive: true });
    git(clone, ['init', '--quiet', '--initial-branch=main']);
    writeFileSync(join(clone, 'README.md'), '# acme\n');
    git(clone, ['add', '--all']);
    git(clone, ['commit', '--quiet', '-m', 'first']);
    git(clone, ['branch', 'generated']);
    writeFileSync(join(clone, 'custom.ts'), 'export const custom = 1;\n');
    git(clone, ['add', '--all']);
    git(clone, ['commit', '--quiet', '-m', 'custom code']);
    git(clone, ['branch', 'next']);
    git(clone, ['remote', 'add', 'origin', remote]);
    git(clone, ['push', '--quiet', 'origin', 'main', 'generated', 'next']);
    core = new CountingCore();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('integrates a push onto the bare remote, and exits 0 without building when the push is the generated commit it made', async () => {
    const generatedBefore = git(remote, ['rev-parse', 'generated']);

    expect(await runPush('feat: add an endpoint')).toBe(ActionExitCode.success);

    const generated = git(remote, ['rev-parse', 'generated']);
    expect(generated).not.toBe(generatedBefore);
    expect(git(remote, ['rev-parse', 'next'])).toBe(git(clone, ['rev-parse', 'next']));
    expect(git(remote, ['ls-tree', '--name-only', 'next', '--', 'package.json', 'custom.ts'])).toBe(
      'custom.ts\npackage.json',
    );
    expect(core.builds).toBe(1);

    const generatedMessage = git(remote, ['log', '-1', '--format=%B', 'generated']);
    expect(await runPush(generatedMessage)).toBe(ActionExitCode.success);

    expect(core.builds).toBe(1);
    expect(git(remote, ['rev-parse', 'generated'])).toBe(generated);
  });

  it('commits the push that adds an endpoint as feat, computed from the SDK-model diff, so the release PR plans a minor', async () => {
    expect(await runPush('Add accounts.delete')).toBe(ActionExitCode.success);

    const message = git(remote, ['log', '-1', '--format=%B', 'generated']);
    expect(message.split('\n\n').slice(0, 2)).toEqual([
      'feat(api): api update',
      `Added methods:\n- ${addedMethodKey}`,
    ]);
    expect(message).not.toContain('chore: update generated SDK');
    expect(core.diffs).toBe(1);
    // F38: the release PR plans from the commits' types, with the rules its release config sets.
    // A feat at 0.2.2 is a minor; the fixed chore text this replaced released the patch 0.2.3.
    const commit = new ConventionalCommitService(
      new GitCommitReaderService(
        new ChildProcessService(new EnvService(), childProcessKillGraceMs),
        'git',
      ),
    ).parseMessage(message);
    expect(commit?.type).toBe('feat');
    const nextVersion = new VersionRulesService().resolveNextVersion(
      '0.2.2',
      commit === null ? [] : [commit],
      readReleaseRules(),
    );
    expect(nextVersion).toBe('0.3.0');
  });

  it('refuses a depth-1 checkout with buildBaseMissing naming fetch-depth, and moves no branch on the remote', async () => {
    const generatedBefore = git(remote, ['rev-parse', 'generated']);
    const nextBefore = git(remote, ['rev-parse', 'next']);
    const shallow = join(root, 'shallow');
    git(root, ['clone', '--quiet', '--depth', '1', pathToFileURL(workspace).href, shallow]);
    cpSync(join(workspace, 'out'), join(shallow, 'out'), { recursive: true });
    workspace = shallow;

    expect(await runPush('Add accounts.delete')).toBe(ActionExitCode.usage);

    expect(reporter.stderr).toContain('fetch-depth: 2');
    expect(git(remote, ['rev-parse', 'generated'])).toBe(generatedBefore);
    expect(git(remote, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(core.builds).toBe(1);
  });

  /** Lands a `package.json` on `next` that the generator's own add conflicts with. */
  function commitConflictingPackageJson(): void {
    git(clone, ['checkout', '--quiet', 'next']);
    writeFileSync(join(clone, 'package.json'), '{ "name": "custom" }\n');
    git(clone, ['add', '--all']);
    git(clone, ['commit', '--quiet', '-m', 'custom package.json']);
    git(clone, ['push', '--quiet', 'origin', 'next']);
    git(clone, ['checkout', '--quiet', 'main']);
  }

  it('opens one pull request on the GitHub API when the integration conflicts', async () => {
    const api = await startScriptedGithubApi();
    commitConflictingPackageJson();

    await runPush('feat: add an endpoint', {
      [repositoryVariable]: 'acme/acme-sdk',
      [apiUrlVariable]: api.origin,
      [tokenVariable]: 'token',
    });

    expect(api.listPulls('acme', 'acme-sdk').map(({ state }) => state)).toEqual(['open']);
    await api.stop();
  });

  it('opens one merge request on the GitLab API under GitLab CI when the integration conflicts', async () => {
    const api = await startScriptedGitlabApi();
    commitConflictingPackageJson();

    await runPush('feat: add an endpoint', {
      GITLAB_CI: 'true',
      GITLAB_TOKEN: 'token',
      [gitlabProjectPathVariable]: 'acme/acme-sdk',
      [gitlabApiUrlVariable]: `${api.origin}/api/v4`,
    });

    expect(api.listMergeRequests('acme/acme-sdk')).toHaveLength(1);
    await api.stop();
  });

  it('opens no review request when no forge is configured, and the conflict stays on local branches', async () => {
    commitConflictingPackageJson();

    await runPush('feat: add an endpoint');

    expect(git(clone, ['branch', '--list', '*merge-conflict'])).toContain('merge-conflict');
  });
});
