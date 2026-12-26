import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { mergeGrammarSources } from '../constants/merge-grammar-sources.constant.js';
import { ConfigBranchConflictException } from '../exceptions/config-branch-conflict.exception.js';
import type { IConfigBranchRequest } from '../interfaces/i-config-branch-request.js';
import type { IIntegratedTreeCheckOutcome } from '../interfaces/i-integrated-tree-check-outcome.js';
import type { IIntegratedTreeCheckRequest } from '../interfaces/i-integrated-tree-check-request.js';
import type { IIntegratedTreeCheck } from '../ports/integrated-tree-check.port.js';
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
  collector,
  commitOn,
  customFile,
  listCodes,
  PassingTreeCheck,
  printed,
  remotePath,
  repositoryPath,
  resetCollector,
  runner,
  setUpChainFixture,
  tearDownChainFixture,
} from './integration-chain-fixture.spec-support.js';
import { LocalGitHost } from './local.git-host.js';
import { MergeChainService } from './merge-chain.service.js';

/**
 * Post-merge vetting of a config branch's merge into its parent (F37 e3, F40 e3): the copy of
 * `feature-x`'s own custom code onto `next` passes the target's type check before `next` moves.
 */

/** A custom file only `feature-x` holds; its `broken` text breaks the scripted check. */
const featureFile: [string, string] = ['src/lib/feature.ts', 'export const feature = 1;\n'];

/** The same custom file, written so that it no longer compiles against the generated code. */
const brokenFeatureFile: [string, string] = [featureFile[0], "export const feature = 'broken';\n"];

/**
 * A type check that flags `src/lib/feature.ts` when it holds `broken`, as a custom file that no
 * longer compiles would; when asked, it also fails every tree on the inherited custom file, as a
 * parent that already fails would.
 */
class ScriptedTreeCheck implements IIntegratedTreeCheck {
  /**
   * @param isParentFailing - whether every tree that holds the inherited custom file fails on it.
   */
  constructor(private readonly isParentFailing = false) {}

  /** {@inheritDoc IIntegratedTreeCheck.check} */
  check(request: IIntegratedTreeCheckRequest): Promise<IIntegratedTreeCheckOutcome> {
    const featurePath = join(request.treeDirectory, featureFile[0]);
    const isFeatureBroken =
      existsSync(featurePath) && readFileSync(featurePath, 'utf8').includes('broken');
    const isCustomFailing =
      this.isParentFailing && existsSync(join(request.treeDirectory, customFile[0]));
    const flaggedPaths = [
      ...(isCustomFailing ? [customFile[0]] : []),
      ...(isFeatureBroken ? [featureFile[0]] : []),
    ];
    return Promise.resolve({
      isPassed: flaggedPaths.length === 0,
      command: 'tsc --noEmit -p tsconfig.json',
      outputExcerpt: flaggedPaths.map((path) => `${path}(1,1): error TS2322`).join('\n'),
      flaggedPaths,
      errors: flaggedPaths.map((path) => `${path}: error TS2322`),
      unresolvedModuleErrors: [],
      isUnresolvedImportCascading: false,
      isCheckedAgainstDependency: false,
      treeModuleNames: [],
    });
  }
}

let service: ConfigBranchService;

/**
 * The request for config branch `feature-x` under `next`.
 *
 * @returns the request.
 */
function featureRequest(): IConfigBranchRequest {
  return { repositoryPath, target: 'typescript', configBranch: 'feature-x', parentBranch: 'next' };
}

/**
 * Reads a ref's commit.
 *
 * @param ref - the ref, in the clone or, with `cwd`, elsewhere.
 * @param cwd - the repository; the SDK clone by default.
 * @returns its commit.
 */
function tipOf(ref: string, cwd = repositoryPath): string {
  return git(cwd, ['rev-parse', ref]);
}

/**
 * Builds `feature-x` once with a passing check, then commits its own custom file.
 *
 * @param file - the custom file `feature-x` adds.
 */
async function buildFeatureWith(file: [string, string]): Promise<void> {
  const names = await service.prepare(featureRequest());
  const commit = commitOn(names.codegenBranch, [apiFile('v0', 'feature')], 'feature build');
  await service.integrate(featureRequest(), commit, new PassingTreeCheck(), collector);
  commitOn('feature-x', [file], 'feature custom code');
  resetCollector();
}

beforeEach(() => {
  setUpChainFixture();
  const repositoryService = new GitRepositoryService(runner, gitExecutable);
  const branches = new GitBranchService(runner, gitExecutable);
  service = new ConfigBranchService(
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

describe('ConfigBranchService.mergeIntoParent post-merge vetting', () => {
  it('a copy that breaks the type check leaves next unchanged and stops with configBranchConflict, opening no review (ON-61)', async () => {
    await buildFeatureWith(brokenFeatureFile);
    const nextBefore = tipOf('next');
    const configTip = tipOf('feature-x');

    const failure = await service
      .mergeIntoParent(
        featureRequest(),
        { treeCheck: new ScriptedTreeCheck(), isPushing: true },
        collector,
      )
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ConfigBranchConflictException);
    expect(String(failure)).toContain(`Copying the custom code of 'feature-x' (${configTip})`);
    expect(String(failure)).toContain(
      `merges cleanly but fails the type check in ${featureFile[0]}`,
    );
    expect(String(failure)).toContain('fix the flagged files, custom code included');
    expect(String(failure)).toContain("'next' has not moved");
    expect(tipOf('next')).toBe(nextBefore);
    expect(tipOf('next', remotePath)).toBe(nextBefore);
    expect(git(repositoryPath, ['branch', '--list', '*merge-conflict'])).toBe('');
    expect(listCodes()).toEqual(['Repo/MergeVetFailed']);
    const [vetFailure] = collector.list();
    expect(vetFailure?.message).toContain(
      "Copying the custom code of 'feature-x' onto 'next' merges cleanly",
    );
    expect(vetFailure?.message).toContain('which the generated code alone passes');
    expect(vetFailure?.message).toContain('ON-61: a config branch opens no review');
    expect(vetFailure?.fix).toContain('git apply --3way');
    expect(vetFailure?.fix).not.toContain('integrated--merge-conflict');
  });

  it('a copy that passes lands on next and, under isPushing, is pushed fast-forward', async () => {
    await buildFeatureWith(featureFile);

    expect(
      await service.mergeIntoParent(
        featureRequest(),
        { treeCheck: new ScriptedTreeCheck(), isPushing: true },
        collector,
      ),
    ).toBe(true);

    expect(git(repositoryPath, ['show', `next:${featureFile[0]}`])).toBe(featureFile[1].trim());
    expect(tipOf('next', remotePath)).toBe(tipOf('next'));
    expect(listCodes()).toEqual([]);
  });

  it('pushes nothing without isPushing', async () => {
    await buildFeatureWith(featureFile);
    const remoteNextBefore = tipOf('next', remotePath);

    await service.mergeIntoParent(
      featureRequest(),
      { treeCheck: new ScriptedTreeCheck(), isPushing: false },
      collector,
    );

    expect(tipOf('next', remotePath)).toBe(remoteNextBefore);
    expect(tipOf('next')).not.toBe(remoteNextBefore);
  });

  it('lands a copy onto a parent that already fails with the same errors, with one Warning', async () => {
    await buildFeatureWith(featureFile);

    expect(
      await service.mergeIntoParent(
        featureRequest(),
        { treeCheck: new ScriptedTreeCheck(true), isPushing: false },
        collector,
      ),
    ).toBe(true);

    expect(git(repositoryPath, ['show', `next:${featureFile[0]}`])).toBe(featureFile[1].trim());
    expect(listCodes()).toEqual(['Repo/MergeVetAlreadyFailing']);
    expect(collector.list()[0]?.message).toContain(
      "'next' already fails the typescript type check (tsc --noEmit -p tsconfig.json) before the copy of 'feature-x'",
    );
  });

  it('refuses a copy that adds an error to a parent that already fails (G2: compared by errors)', async () => {
    await buildFeatureWith(brokenFeatureFile);
    const nextBefore = tipOf('next');

    await expect(
      service.mergeIntoParent(
        featureRequest(),
        { treeCheck: new ScriptedTreeCheck(true), isPushing: false },
        collector,
      ),
    ).rejects.toBeInstanceOf(ConfigBranchConflictException);

    expect(tipOf('next')).toBe(nextBefore);
    expect(listCodes()).toEqual(['Repo/MergeVetFailed']);
    expect(collector.list()[0]?.message).toContain('printing errors that the code before it');
  });
});
