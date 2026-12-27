import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import type { IDiagnostic } from '@stainlex/diagnostics';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { previewCommentAuthor } from '../../apps/action/src/constants/comment-mode.constant.js';
import { previewCommentFileName } from '../../apps/action/src/constants/preview-comment.constant.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../support/scripted-github-api.mjs';
import { repositoryRoot, testTimeoutMs } from './e2e-support.js';
import type { IF40ActionRun } from './interfaces/i-f40-action-run.js';
import type { IF40Workspace } from './interfaces/i-f40-workspace.js';
import {
  addEndpointBranch,
  createRepositories,
  git,
  installTarball,
  linkToolchain,
  listFileHashes,
  prepareF40Workspace,
  runReleasedMode,
  warningBranch,
  writeEvent,
} from './m6-f40-action-support.js';
import {
  addCustomCodeOnNext,
  commitTagParameter,
  customDeclaration,
} from './m6-f40-conflict-support.js';
import {
  botToken,
  editComment,
  openPull,
  postPreviewComment,
  repositoryName,
  repositoryOwner,
  runComment,
} from './m6-f40-forge-support.js';

/**
 * F40's acceptance (M6 task 596), end to end through the released action: `apps/action/dist`
 * committed as the root of a release ref and cloned at depth 1, as a runner checks it out, with no
 * `node_modules` beside it or above it (carry 2). Each sub-action runs as `node <mode>/index.mjs`
 * with its inputs as `INPUT_*` variables, against local repositories and the scripted GitHub API;
 * nothing is pushed or published anywhere else.
 *
 * No run names a check toolchain (`STAINLEX_TOOLCHAIN_NODE_MODULES`), as in a workflow that only
 * swapped `uses:`: the action makes its own (carry 1, fix rounds 1 and 2). Offline, the runner's
 * temporary directory already holds links to this checkout's packages and the released toolchain
 * lockfile, as the action's finished `npm ci` would leave them, so the action reuses them; the
 * negative control shows that an empty directory makes it run `npm ci`, and that the failure leaves
 * nothing behind. TypeScript is the one target `build` ships, so it is the
 * target checked. In the `rest` shard, whose seeded pnpm store packs the readme SDK offline.
 *
 * Order: tests 1 and 2 read the one preview `beforeAll` runs (a second preview would add a minute),
 * and test 5 merges the endpoint branch into `main`, so it runs last; every test opens its own pull
 * request and posts its own comment.
 */

/** The Stainless preview job's inputs, unchanged (F40's list; the upstream example's exact set is UNCONFIRMED). */
const stainlessPreviewInputs: Readonly<Record<string, string>> = {
  INPUT_STAINLESS_API_KEY: 'unused-key',
  INPUT_ORG: 'acme',
  INPUT_PROJECT: 'acme',
  INPUT_OAS_PATH: 'openapi.yml',
  INPUT_CONFIG_PATH: 'stainlex.yml',
  INPUT_GITHUB_TOKEN: botToken,
  INPUT_MAKE_COMMENT: 'true',
  INPUT_MULTIPLE_COMMIT_MESSAGES: 'true',
  INPUT_FAIL_ON: 'error',
};

/** Reads a run's diagnostics from its standard output, failing with everything it printed. */
function readDiagnostics(run: IF40ActionRun): IDiagnostic[] {
  expect(run.stdout.trim().startsWith('['), `${run.stdout}\n${run.stderr}`).toBe(true);
  return JSON.parse(run.stdout) as IDiagnostic[];
}

describe('F40 acceptance through the released action (M6 task 596)', () => {
  let workspace: IF40Workspace;
  let api: IScriptedGithubApi;
  let previewDirectory = '';
  let firstPreview: IF40ActionRun;

  /** The variables a `pull_request` run gets, for a pull request from `headOwner`'s branch. */
  function previewVariables(branch: string, headOwner: string): Record<string, string> {
    git(workspace.api, ['checkout', '--quiet', branch]);
    const eventPath = writeEvent(workspace.root, 'pull-request', {
      pull_request: {
        head: { repo: { full_name: `${headOwner}/${repositoryName}` } },
        base: { repo: { full_name: `${repositoryOwner}/${repositoryName}` } },
      },
    });
    return {
      GITHUB_WORKSPACE: workspace.api,
      GITHUB_REPOSITORY: `${repositoryOwner}/${repositoryName}`,
      GITHUB_API_URL: api.origin,
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_BASE_REF: 'main',
      GITHUB_HEAD_REF: branch,
      INPUT_OUTPUT_DIR: mkdtempSync(join(workspace.root, 'preview-')),
    };
  }

  beforeAll(async () => {
    workspace = prepareF40Workspace();
    api = await startScriptedGithubApi();
    api.authenticateAs(botToken, previewCommentAuthor);
    api.trackBranchTips((branch) => git(workspace.api, ['rev-parse', branch]));
    const variables = previewVariables(addEndpointBranch, repositoryOwner);
    previewDirectory = variables.INPUT_OUTPUT_DIR ?? '';
    firstPreview = await runReleasedMode(workspace, 'preview', {
      ...variables,
      ...stainlessPreviewInputs,
    });
  }, testTimeoutMs);

  afterAll(async () => {
    await api.stop();
    rmSync(workspace.root, { recursive: true, force: true });
  }, testTimeoutMs);

  it(
    'runs from a clean checkout of the released dist/, installing its own check toolchain when none is named (carries 1 and 2)',
    async () => {
      expect(listFileHashes(workspace.action)).toEqual(
        listFileHashes(join(repositoryRoot, 'apps/action/dist')),
      );
      const emptyRunnerTemp = mkdtempSync(join(workspace.root, 'empty-runner-temp-'));
      const installing = await runReleasedMode(workspace, 'preview', {
        ...previewVariables(addEndpointBranch, repositoryOwner),
        RUNNER_TEMP: emptyRunnerTemp,
        npm_config_cache: mkdtempSync(join(workspace.root, 'empty-npm-cache-')),
      });
      expect(installing.exitCode).toBe(1);
      expect(installing.stderr).toContain(
        `Cannot install the check toolchain into ${join(emptyRunnerTemp, 'stainlex-toolchain')}`,
      );
      expect(installing.stderr).toContain('npm ci --ignore-scripts');
      // The failed install leaves nothing a later run could reuse: no toolchain, no partial sibling.
      expect(readdirSync(emptyRunnerTemp)).toEqual([]);
      const namedWithoutTypes = await runReleasedMode(workspace, 'preview', {
        ...previewVariables(addEndpointBranch, repositoryOwner),
        STAINLEX_TOOLCHAIN_NODE_MODULES: linkToolchain(
          join(mkdtempSync(join(workspace.root, 'toolchain-')), 'node_modules'),
          ['@types/jest'],
        ),
      });
      expect(namedWithoutTypes.stderr).toMatch(
        /@types\/jest is not installed with stainlex nor in /,
      );
    },
    testTimeoutMs,
  );

  it(
    'f40-acceptance-1: one comment with success, one new method, no break, and an artefact that installs',
    async () => {
      expect(firstPreview.exitCode, firstPreview.stderr).toBe(0);
      const pull = await openPull(api, repositoryOwner);
      const comment = await runComment(workspace, api, repositoryOwner, previewDirectory);
      expect(comment.exitCode, comment.stderr).toBe(0);

      const comments = api.listComments(repositoryOwner, repositoryName, pull);
      expect(comments).toHaveLength(1);
      const body = comments[0]?.body ?? '';
      expect(comments[0]?.user.login).toBe(previewCommentAuthor);
      expect(body).toContain('Introduced: 0. Fixed: 0.');
      // One new method in the model diff; every surface change it makes to the SDK is additive.
      const sdkDiff = (/## SDK diff\n([\s\S]*?)\n\n/.exec(body)?.[1] ?? '').split('\n');
      const addedMethods = sdkDiff.filter((line) => line.startsWith('- added `'));
      const surfaceChanges = sdkDiff.filter((line) => line.startsWith('- `typescript` '));
      expect(addedMethods).toEqual(['- added `cards.delete`']);
      expect(surfaceChanges.length).toBeGreaterThan(0);
      expect(surfaceChanges.every((line) => line.endsWith(': additive'))).toBe(true);
      expect(addedMethods.length + surfaceChanges.length).toBe(sdkDiff.length);
      expect(body).toContain('The diff passes.\nAcknowledged breaks: 0.');
      const install =
        /`typescript`: `(artefacts\/typescript\/[^`]+\.tgz)`; install with `npm install <file>`/.exec(
          body,
        );
      expect(install, body).not.toBeNull();
      const installed = installTarball(workspace.root, join(previewDirectory, install?.[1] ?? ''));
      expect(installed.exitCode, installed.stderr).toBe(0);
      expect(JSON.parse(installed.stdout)).toMatchObject({ name: 'acme' });
    },
    testTimeoutMs,
  );

  // `github_token` is the upload action's token for its own comment; stainlex's preview posts none
  // (the comment workflow does), so the input is ignored with its Note. F40 acceptance 2 asks for a
  // working preview and a Note per ignored input, not a comment from this job (coordinator ruling).
  it('f40-acceptance-2: the Stainless input set, unchanged, gives a working preview and one Note per ignored input', () => {
    expect(firstPreview.exitCode, firstPreview.stderr).toBe(0);
    expect(readFileSync(join(previewDirectory, previewCommentFileName), 'utf8')).toContain(
      '"headRef": "add-endpoint"',
    );
    const notes = readDiagnostics(firstPreview).map(({ code, message }) => `${code} ${message}`);
    expect(notes.filter((note) => note.startsWith('Migration/HostedServiceKey'))).toEqual(
      ['stainless_api_key', 'org', 'project'].map(
        (name) =>
          `Migration/HostedServiceKey \`${name}\` is accepted and ignored: stainlex runs in your CI and has no hosted service.`,
      ),
    );
    expect(notes.filter((note) => note.startsWith('Action/InputNotUsed'))).toHaveLength(1);
    expect(notes.find((note) => note.startsWith('Action/InputNotUsed'))).toContain('github_token');
    expect(notes).toHaveLength(4);
  });

  it(
    'f40-acceptance-3: fail_on warning fails a pull request that introduces a Warning, and never does not',
    async () => {
      const failing = await runReleasedMode(workspace, 'preview', {
        ...previewVariables(warningBranch, repositoryOwner),
        INPUT_FAIL_ON: 'warning',
      });
      expect(failing.exitCode, failing.stderr).toBe(1);
      expect(readDiagnostics(failing).map(({ code, severity }) => `${code} ${severity}`)).toEqual([
        'Parameter/MissingSchema warning',
      ]);
      const passing = await runReleasedMode(workspace, 'preview', {
        ...previewVariables(warningBranch, repositoryOwner),
        INPUT_FAIL_ON: 'never',
      });
      expect(passing.exitCode, passing.stderr).toBe(0);
      expect(readDiagnostics(passing).map(({ code }) => code)).toEqual(['Parameter/MissingSchema']);
    },
    testTimeoutMs,
  );

  it(
    'f40-acceptance-4: a fork pull request is commented, and its preview makes no forge request and holds no token',
    async () => {
      const before = api.listRecordedRequests().length;
      // The migrated workflow's inputs, `github_token` among them: even holding a token, the
      // unprivileged preview never calls the forge.
      const variables = previewVariables(addEndpointBranch, 'fork');
      const preview = await runReleasedMode(workspace, 'preview', {
        ...variables,
        ...stainlessPreviewInputs,
      });
      expect(preview.exitCode, `${preview.stdout}\n${preview.stderr}`).toBe(0);
      expect(api.listRecordedRequests().slice(before)).toEqual([]);
      // The reporter's order: by severity, then by code.
      expect(readDiagnostics(preview).map(({ code }) => code)).toEqual([
        'Action/ForkPreviewReadOnly',
        'Action/InputNotUsed',
        'Migration/HostedServiceKey',
        'Migration/HostedServiceKey',
        'Migration/HostedServiceKey',
      ]);
      const pull = await openPull(api, 'fork');
      const comment = await runComment(workspace, api, 'fork', variables.INPUT_OUTPUT_DIR ?? '');
      expect(comment.exitCode, comment.stderr).toBe(0);
      expect(api.listComments(repositoryOwner, repositoryName, pull)).toHaveLength(1);
    },
    testTimeoutMs,
  );

  it(
    'resolves a conflict with the AST merge from the clean checkout (fix round 1)',
    async () => {
      const repositories = createRepositories(join(workspace.root, 'conflict'));
      const runBuild = (message: string): Promise<IF40ActionRun> =>
        runReleasedMode(
          workspace,
          'build',
          {
            GITHUB_WORKSPACE: repositories.api,
            GITHUB_EVENT_PATH: writeEvent(workspace.root, 'push', { head_commit: { message } }),
          },
          repositories.api,
        );
      const first = await runBuild('base');
      expect(first.exitCode, first.stderr).toBe(0);
      addCustomCodeOnNext(repositories.api);
      commitTagParameter(repositories.api);

      const conflicting = await runBuild('Add a tag filter to cards.list');

      expect(conflicting.exitCode, conflicting.stderr).toBe(0);
      expect(readDiagnostics(conflicting).map(({ code }) => code)).toContain(
        'Repo/SemanticMergeApplied',
      );
      const cards = git(repositories.sdkRemote, ['show', 'next:src/resources/cards.ts']);
      expect(cards).toContain(customDeclaration);
      expect(cards).toContain('  tag?: string;\n');
    },
    testTimeoutMs,
  );

  it(
    'f40-acceptance-5: after the merge, generated and next receive the commit message as edited in the comment',
    async () => {
      const pull = await openPull(api, repositoryOwner);
      const commentId = await postPreviewComment(api, pull, previewDirectory);
      const edited = 'feat(api): add cards.delete, as a person edited it';
      await editComment(api, commentId, 'feat(api): api update', edited);
      git(workspace.api, ['checkout', '--quiet', 'main']);
      git(workspace.api, ['merge', '--quiet', '--no-ff', addEndpointBranch, '-m', 'Merge']);
      const mergeCommit = git(workspace.api, ['rev-parse', 'HEAD']);
      api.mergePull(repositoryOwner, repositoryName, pull, mergeCommit);
      const branchTip = git(workspace.api, ['rev-parse', addEndpointBranch]);
      const eventPath = writeEvent(workspace.root, 'push', {
        ref: 'refs/heads/main',
        after: mergeCommit,
        commits: [{ id: branchTip }, { id: mergeCommit }],
      });
      const pushVariables = {
        GITHUB_WORKSPACE: workspace.api,
        GITHUB_REPOSITORY: `${repositoryOwner}/${repositoryName}`,
        GITHUB_API_URL: api.origin,
        GITHUB_EVENT_PATH: eventPath,
        INPUT_GITHUB_TOKEN: botToken,
      };
      // The merge runs the SDK's tests: given a toolchain with no Jest, it stops at the test step,
      // after the lint step passed, and pushes nothing.
      const branchesBefore = git(workspace.sdkRemote, ['rev-parse', 'generated', 'next']);
      const withoutJest = await runReleasedMode(workspace, 'push', {
        ...pushVariables,
        STAINLEX_TOOLCHAIN_NODE_MODULES: linkToolchain(
          join(mkdtempSync(join(workspace.root, 'toolchain-')), 'node_modules'),
          ['jest'],
        ),
      });
      expect(withoutJest.exitCode).toBe(1);
      expect(withoutJest.stderr).toMatch(
        /jest\/bin\/jest\.js is not installed with stainlex nor in /,
      );
      expect(git(workspace.sdkRemote, ['rev-parse', 'generated', 'next'])).toBe(branchesBefore);

      const push = await runReleasedMode(workspace, 'push', pushVariables);

      expect(push.exitCode, `${push.stdout}\n${push.stderr}`).toBe(0);
      for (const branch of ['generated', 'next']) {
        expect(git(workspace.sdkRemote, ['log', '-1', '--format=%s', branch])).toBe(edited);
      }
      expect(git(workspace.sdkRemote, ['ls-tree', '--name-only', 'next', '--', 'custom.ts'])).toBe(
        'custom.ts',
      );
    },
    testTimeoutMs,
  );
});
