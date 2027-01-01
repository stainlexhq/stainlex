import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { previewCommentAuthor } from '../../apps/action/src/constants/comment-mode.constant.js';
import {
  specSyncBranch,
  syncWorkflowPath,
} from '../../apps/action/src/constants/sync-mode.constant.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../support/scripted-github-api.mjs';
import { repositoryRoot, testTimeoutMs } from './e2e-support.js';
import type { IF40ActionRun } from './interfaces/i-f40-action-run.js';
import type { IF40Workspace } from './interfaces/i-f40-workspace.js';
import { describeF40Acceptance, expectPassed, readDiagnostics } from './m6-f40-acceptance.js';
import {
  addEndpointBranch,
  createRepositories,
  git,
  linkToolchain,
  listFileHashes,
  prepareF40Workspace,
  runReleasedMode,
  writeEvent,
} from './m6-f40-action-support.js';
import {
  addCustomCodeOnNext,
  commitTagParameter,
  customDeclaration,
} from './m6-f40-conflict-support.js';
import {
  botToken,
  createPreviewVariables,
  repositoryName,
  repositoryOwner,
} from './m6-f40-forge-support.js';
import { typescriptF40Language } from './m6-f40-languages.js';
import { F40WorkflowRunner } from './m6-f40-workflow-runner.js';
import { buildBaseSdk, createSdkRemote, releaseHead } from './m6-success-criterion-7-support.js';
import { criterionTargets } from './m6-success-criterion-7-targets.js';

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
 * nothing behind. The language here is TypeScript;
 * `m6-f40-python-go` holds Python and Go to the same lines (`describeF40Acceptance`). In the `rest` shard, whose seeded pnpm store packs the readme SDK offline.
 */

describeF40Acceptance(typescriptF40Language);

describe('the released action on a clean runner (M6 task 596)', () => {
  let workspace: IF40Workspace;
  let api: IScriptedGithubApi;

  beforeAll(async () => {
    workspace = prepareF40Workspace(typescriptF40Language);
    api = await startScriptedGithubApi();
    api.authenticateAs(botToken, previewCommentAuthor);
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
        ...createPreviewVariables(workspace, api, addEndpointBranch, repositoryOwner),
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
        ...createPreviewVariables(workspace, api, addEndpointBranch, repositoryOwner),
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
    'resolves a conflict with the AST merge from the clean checkout (fix round 1)',
    async () => {
      const repositories = createRepositories(
        join(workspace.root, 'conflict'),
        typescriptF40Language,
      );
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
    'stainlex-spec-sync.yml opens one pull request when the published spec differs from the copy',
    async () => {
      const spec = readFileSync(join(workspace.api, 'openapi.yml'), 'utf8');
      const server = createServer((_request, response) => response.end(`${spec}# published\n`));
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as AddressInfo;
      api.trackBranchTips((branch) => git(workspace.api, ['rev-parse', branch]));

      const run = await new F40WorkflowRunner(workspace, api).run(syncWorkflowPath, {
        eventPath: '',
        repository: [`${repositoryOwner}/${repositoryName}`, workspace.api],
        commit: 'main',
        values: { 'https://example.com/openapi.yml': `http://127.0.0.1:${String(port)}/` },
        variables: {},
      });
      server.close();

      expectPassed(run);
      expect(git(workspace.api, ['show', `${specSyncBranch}:openapi.yml`])).toContain(
        '# published',
      );
      const pulls = api.listPulls(repositoryOwner, repositoryName);
      expect(pulls.map(({ head, base }) => [head.ref, base.ref])).toEqual([
        [specSyncBranch, 'main'],
      ]);
    },
    testTimeoutMs,
  );

  it(
    'stainlex-release.yml opens the release pull request on a push to next of the SDK repository',
    async () => {
      const [typescript] = criterionTargets;
      if (typescript === undefined) {
        throw new Error('there is no TypeScript target');
      }
      const root = join(workspace.root, 'release');
      const sdk = createSdkRemote(root, await buildBaseSdk(root, typescript), typescript);
      const person = join(root, 'person');
      git(root, ['clone', '--quiet', '--branch', 'next', pathToFileURL(sdk).href, person]);
      git(person, ['commit', '--quiet', '--allow-empty', '-m', 'feat: add a thing']);
      git(person, ['push', '--quiet', 'origin', 'next']);
      api.trackBranchTips((branch) => git(sdk, ['rev-parse', branch]));

      const run = await new F40WorkflowRunner(workspace, api).run(
        'workflows/stainlex-release.yml',
        {
          eventPath: writeEvent(workspace.root, 'push', { ref: 'refs/heads/next' }),
          repository: ['acme/acme-sdk', sdk],
          commit: 'next',
          values: { 'your-org/your-config': 'acme/api' },
          variables: {},
        },
      );

      expectPassed(run);
      expect(api.listPulls('acme', 'acme-sdk').map(({ title, head }) => [title, head.ref])).toEqual(
        [['release: 1.3.0', releaseHead]],
      );
      expect(git(sdk, ['show', `${releaseHead}:package.json`])).toContain('"version": "1.3.0"');
    },
    testTimeoutMs,
  );
});
