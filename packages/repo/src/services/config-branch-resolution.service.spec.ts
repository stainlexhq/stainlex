import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { mergeGrammarSources } from '../constants/merge-grammar-sources.constant.js';
import type { IConfigBranchRequest } from '../interfaces/i-config-branch-request.js';
import { ConfigBranchService } from './config-branch.service.js';
import { ConflictResolutionService } from './conflict-resolution.service.js';
import { ConflictReviewService } from './conflict-review.service.js';
import { CustomCodeInvariantService } from './custom-code-invariant.service.js';
import { GeneratedBranchService } from './generated-branch.service.js';
import { GitBranchService } from './git-branch.service.js';
import { git, gitExecutable } from './git-fixture.spec-support.js';
import { GitRepositoryService } from './git-repository.service.js';
import { UnreachableGo } from './go-merge.spec-support.js';
import {
  apiFile,
  chainRequest,
  collector,
  commitOn,
  customFile,
  listCodes,
  PassingTreeCheck,
  printed,
  repositoryPath,
  runner,
  service,
  setUpChainFixture,
  tearDownChainFixture,
} from './integration-chain-fixture.spec-support.js';
import { LocalGitHost } from './local.git-host.js';
import { MergeChainService } from './merge-chain.service.js';

/** The generated file as both the config branch and, once it is merged, `generated` make it. */
const regenerated = apiFile('v1', 'v0');

/** The human's resolution: one line that neither side has. */
const resolved = apiFile('v1-and-custom', 'v0');

/** The config branch and its parent. */
const request = (): IConfigBranchRequest => ({
  repositoryPath,
  target: 'typescript',
  configBranch: 'feature-x',
  parentBranch: 'next',
});

let configBranches: ConfigBranchService;

/**
 * Reads the generated file on a branch.
 *
 * @param branch - the branch.
 * @returns its text, trimmed.
 */
function readApi(branch: string): string {
  return git(repositoryPath, ['show', `${branch}:${regenerated[0]}`]);
}

/**
 * Builds `feature-x` into a conflict with the custom line on `next`, and resolves it by hand on
 * `integrated/feature-x` as the `configBranchConflict` error says.
 *
 * @param resolution - the files the human commits.
 */
async function resolveOnFeature(resolution: ReadonlyArray<[string, string]>): Promise<void> {
  const names = await configBranches.prepare(request());
  const commit = commitOn(names.codegenBranch, [regenerated], 'feature build');
  await expect(
    configBranches.integrate(request(), commit, new PassingTreeCheck(), collector),
  ).rejects.toMatchObject({ conflictingPaths: [regenerated[0]] });
  commitOn(
    names.integratedBranch,
    resolution,
    `resolve feature-x\n\nStainlex-Generated-Commit: ${commit}`,
  );
  await configBranches.integrate(request(), null, new PassingTreeCheck(), collector);
}

/**
 * Lands the build that merges `feature-x`, as `build --integrate --push` does before the copy.
 *
 * @param mergedConfigBranch - the config branch the run merges.
 */
async function buildMerging(mergedConfigBranch: string | undefined): Promise<void> {
  const committedGenerated = commitOn('generated', [regenerated], 'build of the merged config');
  await service.integrate(chainRequest({ committedGenerated, mergedConfigBranch }), collector);
}

/** Expects that the conflict went to a review and `next` did not take the resolution. */
function expectReview(): void {
  expect(listCodes()).toContain('Repo/ConflictPrOpened');
  expect(listCodes()).not.toContain('Repo/ResolutionReplayed');
  expect(readApi('next')).not.toContain('v1');
}

beforeEach(() => {
  setUpChainFixture();
  const repositoryService = new GitRepositoryService(runner, gitExecutable);
  const branches = new GitBranchService(runner, gitExecutable);
  configBranches = new ConfigBranchService(
    {
      git: repositoryService,
      branches,
      generatedBranchService: new GeneratedBranchService(runner, gitExecutable),
      mergeChain: new MergeChainService(repositoryService),
      invariant: new CustomCodeInvariantService(repositoryService),
      conflictReview: new ConflictReviewService(
        repositoryService,
        branches,
        new LocalGitHost((line) => printed.push(line)),
      ),
    },
    new ConflictResolutionService(mergeGrammarSources, new UnreachableGo(), new UnreachableGo()),
  );
});

afterEach(tearDownChainFixture);

describe('ConfigBranchResolutionService (F37 acceptance 4)', () => {
  it('uses the resolution made on feature-x in the build that merges it, and opens no review', async () => {
    await resolveOnFeature([resolved]);
    commitOn('feature-x', [['src/lib/feature.ts', 'export const feature = 1;\n']], 'own code');

    await buildMerging('feature-x');

    expect(listCodes()).toEqual(['Repo/ResolutionReplayed']);
    expect(readApi('next')).toBe(resolved[1].trim());
    expect(git(repositoryPath, ['branch', '--list', '*merge-conflict'])).toBe('');
    const options = { treeCheck: new PassingTreeCheck(), isPushing: false };
    expect(await configBranches.mergeIntoParent(request(), options, collector)).toBe(true);
    expect(git(repositoryPath, ['diff', '--name-only', 'generated', 'next'])).toBe(
      [regenerated[0], customFile[0], 'src/lib/feature.ts'].join('\n'),
    );
  });

  it('opens a review when the build merges no config branch, or another one', async () => {
    await resolveOnFeature([resolved]);

    await buildMerging(undefined);

    expectReview();
  });

  it('opens a review when the config branch does not exist', async () => {
    await resolveOnFeature([resolved]);

    await buildMerging('feature-y');

    expectReview();
  });

  it('opens a review when next changed the file since, so the custom side is another one', async () => {
    await resolveOnFeature([resolved]);
    commitOn('next', [apiFile('custom-2', 'v0')], 'another custom line');

    await buildMerging('feature-x');

    expectReview();
  });

  it('opens a review when next changed the file and back since: a later decision is not undone', async () => {
    await resolveOnFeature([resolved]);
    commitOn('next', [apiFile('v0', 'v0')], 'drop the custom line');
    commitOn('next', [apiFile('custom', 'v0')], 'take it back');

    await buildMerging('feature-x');

    expectReview();
  });

  it('opens a review when the generated side is another one', async () => {
    await resolveOnFeature([resolved]);

    const committedGenerated = commitOn('generated', [apiFile('v1', 'other')], 'another build');
    await service.integrate(
      chainRequest({ committedGenerated, mergedConfigBranch: 'feature-x' }),
      collector,
    );

    expectReview();
  });

  it('opens a review when the resolution holds a line next deleted from another file since', async () => {
    const helper = "export const helper = 'of the parent';";
    commitOn('next', [['src/lib/helper.ts', `${helper}\n`]], 'a helper');
    await resolveOnFeature([[resolved[0], `${resolved[1]}${helper}\n`]]);
    commitOn('next', [['src/lib/helper.ts', '// The helper is gone.\n']], 'delete the helper');

    await buildMerging('feature-x');

    expectReview();
  });

  it('opens a review when the human moved custom code to another file', async () => {
    await resolveOnFeature([regenerated, ['src/lib/moved.ts', "export const a = 'custom';\n"]]);

    await buildMerging('feature-x');

    expectReview();
  });

  it('opens a review when the human dropped custom code away from the conflict', async () => {
    commitOn('next', [[resolved[0], `${apiFile('custom', 'v0')[1]}// far\n`]], 'a custom end');
    await resolveOnFeature([resolved]);

    await buildMerging('feature-x');

    expectReview();
  });

  it('opens a review when next was merged into integrated/feature-x', async () => {
    await resolveOnFeature([resolved]);
    commitOn('next', [['src/lib/later.ts', 'export const later = 2;\n']], 'later');
    git(repositoryPath, ['checkout', '--quiet', 'integrated/feature-x']);
    git(repositoryPath, ['merge', '--quiet', '--no-edit', 'next']);
    git(repositoryPath, ['checkout', '--quiet', 'main']);
    await configBranches.integrate(request(), null, new PassingTreeCheck(), collector);

    await buildMerging('feature-x');

    expectReview();
  });

  it('opens a review when feature-x lacks the tip of integrated/feature-x', async () => {
    await resolveOnFeature([resolved]);
    git(repositoryPath, ['update-ref', 'refs/heads/feature-x', 'next']);

    await buildMerging('feature-x');

    expectReview();
  });
});
