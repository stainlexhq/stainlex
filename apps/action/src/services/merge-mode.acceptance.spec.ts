import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  createStainlexCore,
  EnvService,
  type IBuildOutcome,
  type IBuildRequest,
  type IDiffOutcome,
  type IDiffRequest,
  type IStainlexCore,
} from '@stainlex/core';
import { createDiagnosticsModule } from '@stainlex/diagnostics';
import { GithubGitHost } from '@stainlex/repo';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GithubFakeClient } from '../../../../test/support/github-fake-client.mjs';
import type { IScriptedGithubApi } from '../../../../test/support/interfaces/i-scripted-github-api.js';
import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import {
  assertLoopbackBaseUrl,
  startScriptedGithubApi,
} from '../../../../test/support/scripted-github-api.mjs';
import { eventPathVariable } from '../constants/build-mode.constant.js';
import { previewCommentAuthor } from '../constants/comment-mode.constant.js';
import { apiUrlVariable, repositoryVariable } from '../constants/sync-mode.constant.js';
import { previewCommentMarker } from '../constants/preview-comment-markdown.constant.js';
import { ActionExitCode } from '../enums/action-exit-code.enum.js';
import { ActionMode } from '../enums/action-mode.enum.js';
import { createMergeModeRunner } from '../action.module.js';
import { ActionInputService } from './action-input.service.js';
import { ActionProgramService } from './action-program.service.js';
import { CapturingActionReporter } from './action-reporter.spec-support.js';
import { CommitMessageBlockService } from './commit-message-block.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** The trailer the merge chain adds to each integrated commit (`@stainlex/repo` does not export its key). */
const generatedCommitTrailerKey = 'Stainlex-Generated-Commit';

/** The file a hostile commit message would create if any shell ever ran it. */
const hostileMarkerFile = 'stainlex-590-hostile-marker';

/** An edited body a fork could supply: shell syntax for POSIX and Windows, quotes and an option. */
const hostileBody = [
  `$(touch ${hostileMarkerFile})`,
  `\`touch ${hostileMarkerFile}\``,
  `; touch ${hostileMarkerFile} && echo "double" 'single' | tee ${hostileMarkerFile}`,
  `& type nul > ${hostileMarkerFile} %PATH% ^& echo`,
  '--amend --no-verify',
].join('\n');

const mergeEntry = join('/action', 'dist', ActionMode.merge, 'index.mjs');

/**
 * The real pipeline with the SDK's test step skipped, as the build mode acceptance spec does. Around
 * each diff it records the state of every SDK repository the diff's baseline check reads, so a spec
 * can prove the check leaves those live clones as it found them.
 */
class TestSkippingCore implements Pick<IStainlexCore, 'build' | 'diff'> {
  /** Each clone's state just before a diff, in the order the diffs read them. */
  readonly cloneStatesBeforeDiff: string[] = [];
  /** Each clone's state just after a diff, in the same order. */
  readonly cloneStatesAfterDiff: string[] = [];
  /** The SDK revision each diff's baseline compile check looked at, in the order they ran. */
  readonly baselineRevisions: Array<string | null> = [];

  private readonly core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });

  /**
   * @param readCloneState - reads a clone's refs, worktrees, status, `HEAD` and stashes as text.
   */
  constructor(private readonly readCloneState: (clonePath: string) => string) {}

  build(request: IBuildRequest): Promise<IBuildOutcome> {
    return this.core.build({ ...request, isTestStepSkipped: true });
  }

  async diff(request: IDiffRequest): Promise<IDiffOutcome> {
    const clonePaths = [...(request.sdkRepositoryByTarget?.values() ?? [])];
    this.cloneStatesBeforeDiff.push(...clonePaths.map((path) => this.readCloneState(path)));
    const outcome = await this.core.diff(request);
    this.cloneStatesAfterDiff.push(...clonePaths.map((path) => this.readCloneState(path)));
    this.baselineRevisions.push(...outcome.baselines.map((baseline) => baseline.baselineRevision));
    return outcome;
  }
}

/**
 * The action's merge mode through the real pipeline (F40 acceptance 5): the acme fixture as the API
 * repository at a merge commit, its TypeScript output path a clone of a local bare SDK repository,
 * and the preview comment on the scripted GitHub API (567). Every repository is temporary. Builds
 * run `tsc`, so the file is a `unit-process` spec.
 */
describe('the action merge mode', () => {
  const blocks = new CommitMessageBlockService();
  const fake = new GithubFakeClient();
  let api: IScriptedGithubApi;
  let root: string;
  let workspace: string;
  let clone: string;
  let remote: string;
  let reporter: CapturingActionReporter;
  let core: TestSkippingCore;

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

  /** Posts the preview comment on pull request 7 as the privileged job's bot, with this body as a person left it. */
  async function postComment(body: string): Promise<void> {
    api.authenticateAs('bot-token', previewCommentAuthor);
    const botHost = new GithubGitHost({
      owner: 'o',
      repository: 'r',
      tokenInput: 'bot-token',
      environmentToken: undefined,
      apiBaseUrl: api.origin,
    });
    await botHost.upsertComment('7', previewCommentMarker, body);
  }

  /** Runs the action once, as the merge of pull request 7 at the workspace's `HEAD` started it. */
  async function runMerge(): Promise<ActionExitCode> {
    const eventPath = join(root, 'event.json');
    const mergeCommit = git(workspace, ['rev-parse', 'HEAD']);
    writeFileSync(
      eventPath,
      JSON.stringify({ pull_request: { number: 7, merged: true, merge_commit_sha: mergeCommit } }),
    );
    const inputService = new ActionInputService();
    const program = new ActionProgramService(
      inputService,
      createDiagnosticsModule(),
      reporter,
      new Map([[ActionMode.merge, createMergeModeRunner(core, inputService, workspace)]]),
    );
    return program.run(mergeEntry, {
      [eventPathVariable]: eventPath,
      [repositoryVariable]: 'o/r',
      [apiUrlVariable]: api.origin,
      INPUT_GITHUB_TOKEN: 'token',
    });
  }

  /**
   * A clone's state as text: every ref, the worktrees, the working tree's status with ignored
   * files, `HEAD`, the stashes and a hash of `.git/index`, so any write a baseline check made would
   * change it, a staged change the status could miss included.
   */
  function readCloneState(clonePath: string): string {
    const indexHash = createHash('sha256')
      .update(readFileSync(join(clonePath, '.git', 'index')))
      .digest('hex');
    return [
      ['for-each-ref', '--format=%(refname) %(objectname)'],
      ['worktree', 'list', '--porcelain'],
      ['status', '--porcelain', '--ignored'],
      ['rev-parse', 'HEAD'],
      ['symbolic-ref', '--quiet', 'HEAD'],
      ['stash', 'list'],
    ]
      .map((args) => git(clonePath, args))
      .concat(indexHash)
      .join('\n---\n');
  }

  /** Creates the API repository with a base commit and a merge commit on top. */
  function createApiRepository(): void {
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
    writeFileSync(join(workspace, '.gitignore'), 'out/\n');
    git(workspace, ['init', '--quiet', '--initial-branch=main']);
    git(workspace, ['add', '--all']);
    git(workspace, ['commit', '--quiet', '-m', 'base']);
    writeFileSync(join(workspace, 'README.md'), '# the API\n');
    git(workspace, ['add', '--all']);
    git(workspace, ['commit', '--quiet', '-m', 'Merge pull request #7']);
  }

  /** Creates the bare SDK repository and its clone at the TypeScript output path. */
  function createSdkRepository(): void {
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
  }

  /**
   * Replaces the API repository with a depth-1 clone of it, as `actions/checkout` makes by default,
   * so the merge commit's first parent is not in the checkout. The SDK clone moves across with it.
   */
  function makeShallowCheckout(): void {
    const shallow = join(root, 'shallow');
    git(root, ['clone', '--quiet', '--depth', '1', pathToFileURL(workspace).href, shallow]);
    cpSync(join(workspace, 'out'), join(shallow, 'out'), { recursive: true });
    workspace = shallow;
  }

  /** Adds a `python` target that the config skips, with an output path in the workspace file. */
  function addSkippedPythonTarget(): void {
    const configPath = join(workspace, 'stainlex.yml');
    writeFileSync(configPath, `${readFileSync(configPath, 'utf8')}  python: { skip: true }\n`);
    writeFileSync(
      join(workspace, '.stainlex', 'workspace.json'),
      JSON.stringify({
        openapi_spec: '../openapi.yml',
        stainless_config: '../stainlex.yml',
        targets: {
          typescript: { output_path: '../out/typescript' },
          python: { output_path: '../out/python' },
        },
      }),
    );
    git(workspace, ['add', '--all']);
    git(workspace, ['commit', '--quiet', '-m', 'Merge pull request #7, with python skipped']);
  }

  /** Lists the `Stainlex-*` trailers git parses from a commit's message. */
  function readStainlexTrailers(revision: string): string[] {
    return git(remote, ['log', '-1', '--format=%(trailers:only,unfold)', revision])
      .split('\n')
      .filter((line) => line.toLowerCase().startsWith('stainlex-'));
  }

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-action-merge-spec-'));
    createApiRepository();
    createSdkRepository();
    api = await startScriptedGithubApi();
    fake.api = api;
    assertLoopbackBaseUrl(api.origin);
    reporter = new CapturingActionReporter();
    core = new TestSkippingCore(readCloneState);
  });

  afterEach(async () => {
    await fake.stop();
    rmSync(root, { recursive: true, force: true });
  });

  // The body is hostile, as a fork's edited text may be: it must arrive as data, byte for byte, and
  // no shell may run any part of it.
  it('keeps the stainlex trailers under an edited message', async () => {
    const forged = `${generatedCommitTrailerKey}: ${'0'.repeat(40)}`;
    await postComment(
      blocks.writeBlock('typescript', `feat(api): edited by a person\n\n${hostileBody}\n${forged}`),
    );

    expect(await runMerge()).toBe(ActionExitCode.success);

    for (const revision of ['generated', 'next']) {
      expect(git(remote, ['log', '-1', '--format=%b', revision])).toContain(hostileBody);
    }
    for (const directory of [root, workspace, clone, process.cwd(), tmpdir()]) {
      expect(existsSync(join(directory, hostileMarkerFile))).toBe(false);
    }
    const generated = git(remote, ['rev-parse', 'generated']);
    expect(git(remote, ['log', '-1', '--format=%s', 'generated'])).toBe(
      'feat(api): edited by a person',
    );
    expect(git(remote, ['log', '-1', '--format=%B', 'generated'])).not.toContain('0'.repeat(40));
    expect(readStainlexTrailers('generated').map((line) => line.split(':')[0])).toEqual([
      'Stainlex-Generator',
      'Stainlex-Spec-Hash',
      'Stainlex-Config-Hash',
    ]);
    expect(git(remote, ['log', '-1', '--format=%s', 'next'])).toBe('feat(api): edited by a person');
    expect(
      readStainlexTrailers('next').filter((line) => line.startsWith(generatedCommitTrailerKey)),
    ).toEqual([`${generatedCommitTrailerKey}: ${generated}`]);
    expect(git(remote, ['ls-tree', '--name-only', 'next', '--', 'custom.ts'])).toBe('custom.ts');
  }, 60_000);

  // The computed message builds both diff sides and compiles the clone's baseline before the
  // integrating build, about 25 s alone: over the project's 30 s limit when the machine is busy.
  // It also proves the baseline check leaves the live clone's refs, worktrees and files untouched.
  it('raises the Warning for a broken block and integrates with the computed message', async () => {
    await postComment('<!-- stainlex:commit-message target=typescript -->\n```text\nfeat: open');

    expect(await runMerge()).toBe(ActionExitCode.success);

    expect(core.cloneStatesBeforeDiff).toHaveLength(1);
    expect(core.cloneStatesAfterDiff).toEqual(core.cloneStatesBeforeDiff);
    expect(core.baselineRevisions).toEqual([git(clone, ['rev-parse', 'main'])]);

    expect(reporter.stdout + reporter.stderr).toContain('Action/CommitMessageUnreadable');
    expect(git(remote, ['log', '-1', '--format=%s', 'generated'])).toBe('feat(api): api update');
    expect(git(remote, ['log', '-1', '--format=%s', 'next'])).toBe('feat(api): api update');
  }, 60_000);

  it('asks only about the enabled targets, so a skipped one never forces the diff', async () => {
    addSkippedPythonTarget();
    makeShallowCheckout();
    await postComment(blocks.writeBlock('typescript', 'feat(api): edited by a person'));

    expect(await runMerge()).toBe(ActionExitCode.success);

    expect(git(remote, ['log', '-1', '--format=%s', 'generated'])).toBe(
      'feat(api): edited by a person',
    );
    expect(git(remote, ['log', '-1', '--format=%s', 'next'])).toBe('feat(api): edited by a person');
  }, 60_000);

  it('names the fetch-depth fix when a computed message needs a first parent the checkout lacks', async () => {
    makeShallowCheckout();
    const before = git(remote, ['rev-parse', 'generated', 'next']);

    expect(await runMerge()).toBe(ActionExitCode.usage);

    const output = reporter.stdout + reporter.stderr;
    expect(output).toContain('fetch-depth: 2');
    expect(output).not.toContain("No commit '");
    expect(git(remote, ['rev-parse', 'generated', 'next'])).toBe(before);
  }, 60_000);
});
