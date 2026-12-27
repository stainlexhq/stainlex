import { spawnSync } from 'node:child_process';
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

import { EnvService } from '@stainlex/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IReleaseEvent } from '../../apps/action/src/interfaces/i-release-event.js';
import { CommitMessageBlockService } from '../../apps/action/src/services/commit-message-block.service.js';
import type { IDiffJsonReport } from '../../packages/core/src/index.js';
import { GithubFakeClient } from '../support/github-fake-client.mjs';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { assertLoopbackBaseUrl, startScriptedGithubApi } from '../support/scripted-github-api.mjs';
import { planPyrightSeed } from '../../tools/seed-pyright.mjs';
import { renameModel } from '../support/spec-edits.mjs';
import { repositoryRoot, resolveSuiteScratchRoot, testTimeoutMs } from './e2e-support.js';
import type { IC7Target } from './interfaces/i-c7-target.js';
import { git } from './m6-f38-release-support.js';
import { runMerge, runPreviewAndComment, runRelease } from './m6-success-criterion-7-modes.js';
import {
  buildBaseSdk,
  cloneSdkRemote,
  copyReleaseConfig,
  createApiRepository,
  createSdkRemote,
  mergeSpecChange,
  releaseHead,
  sdkRepositoryName,
  specPullNumber,
} from './m6-success-criterion-7-support.js';
import { criterionTargets } from './m6-success-criterion-7-targets.js';

/**
 * Success criterion 7 against the fakes (M6 task 597): a spec change reaches the registry through the
 * customer's CI. Each stage is the action's own mode, run in the checkout its workflow runs it in,
 * with the scripted GitHub API (task 567) as the forge and a registry fake (task 583) as the
 * registry. Nothing reaches the network and nothing is really published.
 *
 *   spec change on a branch -> `preview` against the SDK clone (comment on the PR) -> merge ->
 *   `merge` (SDK `next`, from the comment's commit message) -> `release` on the push (release PR) ->
 *   merge the release PR -> `release` on the merged PR (tag and release) -> the released tree's own
 *   publish step against the target's registry fake.
 *
 * One flow, run for each target of `criterionTargets`. TypeScript, Python (shipped in task 520-P) and
 * Go (shipped in task 520-G) run. A target whose writer is in the `preview` release state is skipped
 * with the writer's own reason, because `diff` does not list it.
 *
 * Not run: the workflows' YAML and the forge's own merge. The scripted API does not merge, so the PR
 * is marked merged and git merges the branches. The npm step runs the released `bin/publish-npm`
 * over the released files with the real npm CLI against the fake; only `pnpm` (the build, with no
 * dependencies to install offline) and `jq` are stubbed, as task 579 stubs them.
 *
 * UNCONFIRMED, and so not asserted: that GitHub, npm and the workflows behave as their fakes do.
 */
const scratchRoot = resolveSuiteScratchRoot('m6-success-criterion-7');
const blocks = new CommitMessageBlockService();
const cliPath = join(repositoryRoot, 'apps/cli/dist/main.js');

/** The commit message the preview computes for the spec change, which the merge must reuse. */
const computedMessage = 'fix(api): api update\n\nChanged methods:\n- accounts.create (parameters)';

/** The subject of {@link computedMessage}, a `fix`, so the release bumps the patch of 1.2.3. */
const computedSubject = 'fix(api): api update';

/** The version the release PR chooses for that `fix`. */
const releaseVersion = '1.2.4';

/**
 * Finds out whether the target's writer is shipped: a diff of a renamed model lists the target only
 * when the core builds it. A writer in the `preview` release state is registered but not built.
 *
 * @param target - the target, whose own config the probe enables (a Go target needs its module path).
 * @returns whether the diff names the target.
 * @throws Error when the CLI is not built or the probe diff fails.
 */
function isTargetShipped(target: IC7Target): boolean {
  if (!existsSync(cliPath)) {
    throw new Error(`The CLI is not built at ${cliPath}. Run pnpm build first.`);
  }
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-c7-probe-'));
  try {
    cpSync(join(repositoryRoot, 'test/fixtures/acme/m0'), directory, { recursive: true });
    const configPath = join(directory, 'stainlex.yml');
    const config = readFileSync(configPath, 'utf8');
    writeFileSync(configPath, `${config}  ${target.target}: ${target.targetConfig}\n`);
    git(directory, ['init', '--quiet', '--initial-branch=main']);
    git(directory, ['add', '--all']);
    git(directory, ['commit', '--quiet', '-m', 'baseline']);
    writeFileSync(configPath, renameModel(readFileSync(configPath, 'utf8')));
    const probe = spawnSync(process.execPath, [cliPath, 'diff', 'main', '--format', 'json'], {
      cwd: directory,
      encoding: 'utf8',
    });
    if (probe.status !== 0) {
      throw new Error(
        `The ${target.target} probe diff exited ${String(probe.status)}: ${probe.stderr}`,
      );
    }
    return (JSON.parse(probe.stdout) as IDiffJsonReport).targets.some(
      (entry) => entry.target === target.target,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('success criterion 7 against the fakes (M6 task 597)', () => {
  const fake = new GithubFakeClient();
  let api: IScriptedGithubApi;

  beforeAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
    // The Python case's integrated-tree check runs pyright: the seeded one, unless the caller set its own.
    if (new EnvService().resolveProcessEnvironment().STAINLEX_TOOLCHAIN_PYRIGHT === undefined) {
      vi.stubEnv('STAINLEX_TOOLCHAIN_PYRIGHT', planPyrightSeed(repositoryRoot).entryPath);
    }
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  beforeEach(async () => {
    api = await startScriptedGithubApi();
    fake.api = api;
    assertLoopbackBaseUrl(api.origin);
  });

  afterEach(async () => {
    await fake.stop();
  });

  /** Runs the whole flow for one target and checks every hand-off. */
  async function runCriterion(target: IC7Target): Promise<void> {
    const root = join(scratchRoot, target.target);
    mkdirSync(root, { recursive: true });
    const baseSdk = await buildBaseSdk(root, target);
    const sdkRemotePath = createSdkRemote(root, baseSdk, target);
    const apiPath = createApiRepository(root, target);
    const configPath = copyReleaseConfig(root, apiPath);
    const repositories = { apiPath, sdkRemotePath, configPath };
    api.trackBranchTips((branch) => git(sdkRemotePath, ['rev-parse', `refs/heads/${branch}`]));

    // 1. Preview, with the SDK clone as its baseline: the comment shows the change and its message.
    cloneSdkRemote(repositories, target);
    git(apiPath, ['checkout', '--quiet', 'spec-change']);
    const preview = await runPreviewAndComment(api, apiPath, join(root, 'preview'));
    expect(preview.outcome.error).toBeNull();
    const [comment] = api.listComments('o', 'r', specPullNumber);
    expect(comment?.body).not.toContain('No change.');
    expect(comment?.body).toContain('accounts.create');
    const message =
      blocks.readBlocks(comment?.body ?? '').find((block) => block.target === target.target)
        ?.message ?? '';
    expect(message).toBe(computedMessage);

    // 2. Merge: the SDK's `generated` and `next` get that message.
    git(apiPath, ['checkout', '--quiet', 'main']);
    const mergeCommit = mergeSpecChange(apiPath);
    const merged = await runMerge(root, apiPath, mergeCommit, api);
    expect(merged.error).toBeNull();
    for (const branch of ['generated', 'next']) {
      expect(git(sdkRemotePath, ['log', '-1', '--format=%B', branch])).toContain(message);
      expect(git(sdkRemotePath, ['log', '-1', '--format=%s', branch])).toBe(computedSubject);
    }

    // 3. Release, on the push to `next`: the release PR.
    const sdkCheckout = join(root, 'sdk-checkout');
    git(root, ['clone', '--quiet', sdkRemotePath, sdkCheckout]);
    const base = { sdkCheckout, configPath, repository: sdkRepositoryName };
    const pushed = await runRelease(
      root,
      { ...base, name: 'push-event', event: { ref: 'refs/heads/next' } },
      api,
    );
    expect(pushed.error).toBeNull();
    const [pull] = api.listPulls('acme', 'acme-sdk');
    expect(api.listPulls('acme', 'acme-sdk')).toHaveLength(1);
    expect(pull?.title).toBe(`release: ${releaseVersion}`);
    expect(pull?.body).toContain('api update');

    // 4. Merge the release PR, then release on the merged event.
    git(sdkCheckout, ['fetch', '--quiet', 'origin']);
    git(sdkCheckout, ['checkout', '--quiet', 'main']);
    git(sdkCheckout, [
      'merge',
      '--quiet',
      '--no-ff',
      '-m',
      'Merge release',
      `origin/${releaseHead}`,
    ]);
    git(sdkCheckout, ['push', '--quiet', 'origin', 'main']);
    const releaseCommit = git(sdkCheckout, ['rev-parse', 'HEAD']);
    api.mergePull('acme', 'acme-sdk', pull?.number ?? 1, releaseCommit);
    const closed: IReleaseEvent = {
      action: 'closed',
      pull_request: {
        number: pull?.number ?? 1,
        title: pull?.title ?? '',
        body: pull?.body ?? null,
        merged: true,
        merge_commit_sha: releaseCommit,
        head: {
          ref: releaseHead,
          sha: git(sdkRemotePath, ['rev-parse', `refs/heads/${releaseHead}`]),
          repo: { full_name: sdkRepositoryName },
        },
        base: { ref: 'main', sha: releaseCommit, repo: { full_name: sdkRepositoryName } },
      },
    };
    const released = await runRelease(root, { ...base, name: 'closed-event', event: closed }, api);
    expect(released.error).toBeNull();
    expect(git(sdkRemotePath, ['rev-parse', `v${releaseVersion}^{commit}`])).toBe(releaseCommit);
    expect(api.listReleases('acme', 'acme-sdk').map(({ tag_name: tag }) => tag)).toEqual([
      `v${releaseVersion}`,
    ]);

    // 5. Publish the released tree to the target's registry fake.
    const releasedTree = join(root, 'released-tree');
    cpSync(sdkCheckout, releasedTree, {
      recursive: true,
      filter: (path) => !path.endsWith('.git'),
    });
    const publication = await target.publish({
      releasedTree,
      version: releaseVersion,
      tag: `v${releaseVersion}`,
      root,
    });
    expect(publication.released.version).toBe(releaseVersion);
    expect(publication.published).toEqual(publication.released);
  }

  for (const target of criterionTargets) {
    const isShipped = isTargetShipped(target);
    const reason = `skipped until the ${target.target} writer is shipped: its releaseState is preview, so diff does not list it`;
    it.skipIf(!isShipped)(
      `${target.target}: a spec change reaches the registry fake${isShipped ? '' : ` [${reason}]`}`,
      () => runCriterion(target),
      testTimeoutMs * 2,
    );
  }
});
