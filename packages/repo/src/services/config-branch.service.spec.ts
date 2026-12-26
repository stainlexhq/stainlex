import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigBranchConflictException } from '../exceptions/config-branch-conflict.exception.js';
import { ConfigBranchRefusedException } from '../exceptions/config-branch-refused.exception.js';
import { mergeGrammarSources } from '../constants/merge-grammar-sources.constant.js';
import type { IConfigBranchMergeOptions } from '../interfaces/i-config-branch-merge-options.js';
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
import { commitFiles, git, gitExecutable } from './git-fixture.spec-support.js';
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
  repositoryPath,
  resetCollector,
  runner,
  setUpChainFixture,
  tearDownChainFixture,
} from './integration-chain-fixture.spec-support.js';
import { LocalGitHost } from './local.git-host.js';
import { MergeChainService } from './merge-chain.service.js';

/** The type check most builds pass, so post-merge vetting lands every merged pick. */
const passingCheck = new PassingTreeCheck();

/** A merge into the parent that passes the type check and pushes nothing. */
const unpushedMerge: IConfigBranchMergeOptions = { treeCheck: passingCheck, isPushing: false };

/**
 * A type check that flags the inherited custom file once the generated API's last line is
 * `renamed`, as a renamed export a custom file imports would; fails every tree when asked, as a
 * machine without the SDK's dependencies would; and throws on `throws`, as a check that cannot run.
 */
class ScriptedTreeCheck implements IIntegratedTreeCheck {
  /**
   * @param isEveryTreeFailing - whether every tree fails, flagging the custom file where it exists.
   */
  constructor(private readonly isEveryTreeFailing = false) {}

  /** {@inheritDoc IIntegratedTreeCheck.check} */
  check(request: IIntegratedTreeCheckRequest): Promise<IIntegratedTreeCheckOutcome> {
    const api = readFileSync(join(request.treeDirectory, 'src/api.ts'), 'utf8');
    if (api.includes("f = 'throws'")) {
      return Promise.reject(new Error('the check timed out'));
    }
    const isFailing = this.isEveryTreeFailing || api.includes("f = 'renamed'");
    const flaggedPaths =
      isFailing && existsSync(join(request.treeDirectory, customFile[0])) ? [customFile[0]] : [];
    return Promise.resolve({
      isPassed: !isFailing,
      command: 'tsc --noEmit -p tsconfig.json',
      outputExcerpt: isFailing ? `${customFile[0]}(1,1): error TS2724` : '',
      flaggedPaths,
      errors: flaggedPaths.map((path) => `${path}: error TS2724`),
      unresolvedModuleErrors: [],
      isUnresolvedImportCascading: false,
      isCheckedAgainstDependency: false,
      treeModuleNames: [],
    });
  }
}

/** A custom file that only the config branch holds. */
const featureFile: [string, string] = ['src/lib/feature.ts', 'export const feature = 1;\n'];

/** A custom file `feature-x` adds after its first merge. */
const laterFile: [string, string] = ['src/lib/later.ts', 'export const later = 2;\n'];

/**
 * A custom file whose two marked lines are the same, so changing both gives two identical hunks.
 *
 * @param marker - the value of both marked lines.
 * @returns the file's path and content.
 */
function twinFile(marker: string): [string, string] {
  const twin = `export const twin = '${marker}';`;
  return ['src/lib/twins.ts', [twin, '// one', '// two', '// three', twin, ''].join('\n')];
}

/**
 * Lists the files a branch holds.
 *
 * @param branch - the branch.
 * @returns their paths.
 */
function listFiles(branch: string): string[] {
  return git(repositoryPath, ['ls-tree', '-r', '--name-only', branch]).split('\n');
}

/**
 * Runs git commands on a branch of the clone, then returns to `main`.
 *
 * @param branch - the branch to check out.
 * @param commands - the git commands to run there, in order.
 */
function runOn(branch: string, ...commands: string[][]): void {
  git(repositoryPath, ['checkout', '--quiet', branch]);
  for (const gitArguments of commands) {
    git(repositoryPath, gitArguments);
  }
  git(repositoryPath, ['checkout', '--quiet', 'main']);
}

/**
 * Merges `feature-x` once with its custom file, then deletes that file on `next`: where every
 * ON-63 probe starts.
 *
 * @returns `next`'s tip after the deletion.
 */
async function mergeOnceThenDropOnNext(): Promise<string> {
  await buildFeature([apiFile('v0', 'feature')]);
  commitOn('feature-x', [featureFile], 'feature custom code');
  await service.mergeIntoParent(featureRequest(), unpushedMerge, collector);
  runOn(
    'next',
    ['rm', '--quiet', featureFile[0]],
    ['commit', '--quiet', '-m', 'drop feature.ts on next'],
  );
  return tipOf('next');
}

/**
 * Merges `feature-x` once, re-lands that copy on `next` under another message (as a forge squash
 * or a hand-typed record would), deletes the copied file on `next`, and gives `feature-x` a later
 * file: where every probe of a record git does not parse as a trailer starts.
 *
 * @param relandedMessage - builds the re-landed copy's message from the copy's record value.
 * @returns `next`'s tip after the deletion.
 */
async function mergeOnceThenRelandAs(relandedMessage: (record: string) => string): Promise<string> {
  await buildFeature([apiFile('v0', 'feature')]);
  commitOn('feature-x', [featureFile], 'feature custom code');
  await service.mergeIntoParent(featureRequest(), unpushedMerge, collector);
  const record = `feature-x ${tipOf('feature-x')}`;
  const relanded = git(repositoryPath, [
    'commit-tree',
    'next^{tree}',
    '-p',
    'next^',
    '-m',
    relandedMessage(record),
  ]);
  git(repositoryPath, ['update-ref', 'refs/heads/next', relanded]);
  runOn(
    'next',
    ['rm', '--quiet', featureFile[0]],
    ['commit', '--quiet', '-m', 'drop feature.ts on next'],
  );
  commitOn('feature-x', [laterFile], 'later');
  return tipOf('next');
}

/**
 * Builds `feature-y` with generated `src/ygen.ts` and gives it a custom file.
 */
async function buildFeatureY(): Promise<void> {
  const request = { ...featureRequest(), configBranch: 'feature-y' };
  const names = await service.prepare(request);
  const commit = commitOn(names.codegenBranch, [['src/ygen.ts', 'export const ygen = 1;\n']], 'y');
  await service.integrate(request, commit, passingCheck, collector);
  commitOn('feature-y', [['src/lib/ybranch.ts', 'export const y = 3;\n']], 'y code');
}

/**
 * A generated class, then the same class with one method added at its end.
 *
 * @param method - the method text appended after `get`, or an empty string.
 * @returns the file's path and content.
 */
function clientFile(method: string): [string, string] {
  return [
    'src/client.ts',
    `export class Client {\n  get(): string {\n    return 'v1';\n  }${method}\n}\n`,
  ];
}

let invariant: CustomCodeInvariantService;
let conflictReview: ConflictReviewService;
let repositoryService: GitRepositoryService;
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
 * Builds `feature-x` once: prepares its branches, commits generated output on `codegen/feature-x`,
 * and integrates it.
 *
 * @param files - the build's generated files.
 * @returns the `codegen/feature-x` commit.
 */
async function buildFeature(files: ReadonlyArray<[string, string]>): Promise<string> {
  const names = await service.prepare(featureRequest());
  const commit = commitOn(names.codegenBranch, files, 'feature build');
  await service.integrate(featureRequest(), commit, passingCheck, collector);
  return commit;
}

/**
 * Reads a ref's commit.
 *
 * @param ref - the ref.
 * @returns its commit.
 */
function tipOf(ref: string): string {
  return git(repositoryPath, ['rev-parse', ref]);
}

beforeEach(() => {
  setUpChainFixture();
  repositoryService = new GitRepositoryService(runner, gitExecutable);
  const branches = new GitBranchService(runner, gitExecutable);
  invariant = new CustomCodeInvariantService(repositoryService);
  conflictReview = new ConflictReviewService(
    repositoryService,
    branches,
    new LocalGitHost((line) => printed.push(line)),
  );
  service = new ConfigBranchService(
    {
      git: repositoryService,
      branches,
      generatedBranchService: new GeneratedBranchService(runner, gitExecutable),
      mergeChain: new MergeChainService(repositoryService),
      invariant,
      conflictReview,
    },
    new ConflictResolutionService(mergeGrammarSources, new UnreachableGo(), new UnreachableGo()),
  );
});

afterEach(tearDownChainFixture);

describe('ConfigBranchService', () => {
  it('a custom file on next appears on integrated/feature-x', async () => {
    const nextBefore = tipOf('next');
    const generatedBefore = tipOf('generated');
    const checkSpy = vi.spyOn(invariant, 'check');

    const commit = await buildFeature([apiFile('v0', 'feature')]);

    expect(git(repositoryPath, ['show', 'integrated/feature-x:src/lib/custom.ts'])).toBe(
      customFile[1].trim(),
    );
    expect(git(repositoryPath, ['show', 'integrated/feature-x:src/api.ts'])).toBe(
      apiFile('custom', 'feature')[1].trim(),
    );
    const integratedTrailers = git(repositoryPath, [
      'log',
      '--first-parent',
      '--format=%(trailers:key=Stainlex-Generated-Commit,valueonly)',
      'next..integrated/feature-x',
    ]);
    expect(integratedTrailers).toBe(commit);
    expect(tipOf('feature-x')).toBe(tipOf('integrated/feature-x'));
    expect(tipOf('next')).toBe(nextBefore);
    expect(tipOf('generated')).toBe(generatedBefore);
    expect(checkSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        generatedBranch: 'codegen/feature-x',
        integratedBranch: 'integrated/feature-x',
      }),
      collector,
    );
    expect(listCodes()).toEqual([]);
  });

  it('a custom file only on feature-x reaches next after the merge', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');

    expect(await service.mergeIntoParent(featureRequest(), unpushedMerge, collector)).toBe(true);

    expect(git(repositoryPath, ['show', 'next:src/lib/feature.ts'])).toBe(featureFile[1].trim());
    expect(git(repositoryPath, ['show', 'next:src/api.ts'])).toBe(
      apiFile('custom', 'v0')[1].trim(),
    );
    expect(git(repositoryPath, ['diff', '--name-only', 'generated', 'next']).split('\n')).toEqual([
      'src/api.ts',
      'src/lib/custom.ts',
      'src/lib/feature.ts',
    ]);
    expect(
      git(repositoryPath, [
        'log',
        '-1',
        '--format=%(trailers:key=Stainlex-Config-Branch-Commit,valueonly)',
        'next',
      ]),
    ).toBe(`feature-x ${tipOf('feature-x')}`);
    expect(listCodes()).toEqual([]);
  });

  it.skip('a conflict resolved on feature-x is not reopened on next (Repo/ResolutionReplayed): phase 3, ON-59', () =>
    undefined);

  it('Q: a second merge of feature-x is refused, leaving next alone (ON-64)', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');
    await service.mergeIntoParent(featureRequest(), unpushedMerge, collector);
    commitOn('feature-x', [laterFile], 'later');
    const nextAfterFirst = tipOf('next');

    const merge = service.mergeIntoParent(featureRequest(), unpushedMerge, collector);

    await expect(merge).rejects.toBeInstanceOf(ConfigBranchRefusedException);
    await expect(merge).rejects.toThrow('a config branch merges once');
    await expect(merge).rejects.toThrow("Start a new config branch from 'next'");
    expect(tipOf('next')).toBe(nextAfterFirst);
  });

  it('P0: after next deletes a copied file, a second merge is refused and the file stays deleted', async () => {
    const nextBefore = await mergeOnceThenDropOnNext();

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow('a config branch merges once');
    expect(tipOf('next')).toBe(nextBefore);
    expect(listFiles('next')).not.toContain(featureFile[0]);
  });

  it('Q1: refuses a re-merge after integrated/feature-x merged next in, leaving next alone', async () => {
    const nextBefore = await mergeOnceThenDropOnNext();
    runOn('integrated/feature-x', ['merge', '--quiet', '--no-edit', 'next']);
    runOn('feature-x', ['merge', '--quiet', '--no-edit', 'integrated/feature-x']);

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow(ConfigBranchRefusedException);
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('Q2: refuses a re-merge after integrated/feature-x is recreated, leaving next alone', async () => {
    const nextBefore = await mergeOnceThenDropOnNext();
    git(repositoryPath, ['branch', '-D', 'integrated/feature-x']);
    await service.prepare(featureRequest());
    runOn('feature-x', ['merge', '--quiet', '--no-edit', 'integrated/feature-x']);

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow('a config branch merges once');
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('Q3: refuses a re-merge when the copy reached next through a second parent', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');
    await service.mergeIntoParent(featureRequest(), unpushedMerge, collector);
    git(repositoryPath, ['branch', 'side', 'next~1']);
    commitOn('side', [['src/lib/side.ts', 'export const side = 1;\n']], 'side work');
    runOn('side', ['merge', '--quiet', '--no-edit', 'next']);
    git(repositoryPath, ['branch', '-f', 'next', 'side']);
    commitOn('feature-x', [laterFile], 'later');
    const nextBefore = tipOf('next');

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow('a config branch merges once');
    expect(tipOf('next')).toBe(nextBefore);
  });

  it("Q4: refuses a re-merge whose record is a commit's second trailer value", async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');
    const copied = tipOf('feature-x');
    runOn('next', [
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'hand copy of two branches',
      '--trailer',
      `Stainlex-Config-Branch-Commit: feature-y ${tipOf('main')}`,
      '--trailer',
      `Stainlex-Config-Branch-Commit: feature-x ${copied}`,
    ]);
    const nextBefore = tipOf('next');

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow('a config branch merges once');
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('Q7: refuses a re-merge after an older copy is cherry-picked back onto next', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');
    await service.mergeIntoParent(featureRequest(), unpushedMerge, collector);
    const firstCopy = tipOf('next');
    runOn('next', ['cherry-pick', '--allow-empty', '--keep-redundant-commits', firstCopy]);
    commitOn('feature-x', [laterFile], 'later');
    const nextBefore = tipOf('next');

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow('a config branch merges once');
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('counts identical hunks: a copy that drops one of two identical hunks is a Fatal', async () => {
    commitOn('next', [twinFile('old')], 'twin file on next');
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [twinFile('new')], 'change both twins');
    const nextBefore = tipOf('next');
    const fingerprintHunks = repositoryService.fingerprintHunks.bind(repositoryService);
    const twins = await fingerprintHunks(repositoryPath, 'feature-x~1', 'feature-x', []);
    expect(twins).toHaveLength(2);
    expect(twins[0]?.patchId).toBe(twins[1]?.patchId);
    vi.spyOn(repositoryService, 'fingerprintHunks').mockImplementation(
      async (path, from, to, excluded) => {
        const hunks = await fingerprintHunks(path, from, to, excluded);
        return from === nextBefore ? hunks.slice(1) : hunks;
      },
    );

    expect(await service.mergeIntoParent(featureRequest(), unpushedMerge, collector)).toBe(false);

    expect(listCodes()).toEqual(['Repo/CustomCodeChanged']);
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('a copy that changes more than the branch-only code is a Fatal, and next is reset', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');
    const nextBefore = tipOf('next');
    const fingerprintHunks = repositoryService.fingerprintHunks.bind(repositoryService);
    vi.spyOn(repositoryService, 'fingerprintHunks').mockImplementation(
      async (path, from, to, excluded) => {
        const hunks = await fingerprintHunks(path, from, to, excluded);
        const stray = { path: 'src/lib/custom.ts', patchId: 'stray', oldRange: null };
        return from === nextBefore ? [...hunks, stray] : hunks;
      },
    );

    expect(await service.mergeIntoParent(featureRequest(), unpushedMerge, collector)).toBe(false);

    expect(listCodes()).toEqual(['Repo/CustomCodeChanged']);
    expect(collector.list()[0]?.message).toContain('src/lib/custom.ts');
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('P3: refuses a merge of a feature-x amended since its copy, leaving next alone', async () => {
    const nextBefore = await mergeOnceThenDropOnNext();
    git(repositoryPath, ['checkout', '--quiet', 'feature-x']);
    commitFiles(repositoryPath, [laterFile], 'unused');
    git(repositoryPath, ['reset', '--quiet', '--soft', 'HEAD~2']);
    git(repositoryPath, ['commit', '--quiet', '-m', 'feature code, amended']);
    git(repositoryPath, ['checkout', '--quiet', 'main']);

    const merge = service.mergeIntoParent(featureRequest(), unpushedMerge, collector);

    await expect(merge).rejects.toBeInstanceOf(ConfigBranchRefusedException);
    await expect(merge).rejects.toThrow('rewritten, amended or rebased');
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('P1: refuses a merge of a feature-x that merged next in, leaving next alone', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');
    await service.mergeIntoParent(featureRequest(), unpushedMerge, collector);
    runOn('feature-x', ['merge', '--quiet', '--no-edit', 'next']);
    runOn(
      'next',
      ['rm', '--quiet', featureFile[0]],
      ['commit', '--quiet', '-m', 'drop feature.ts on next'],
    );
    commitOn('feature-x', [laterFile], 'later');
    const nextBefore = tipOf('next');

    const merge = service.mergeIntoParent(featureRequest(), unpushedMerge, collector);

    await expect(merge).rejects.toBeInstanceOf(ConfigBranchRefusedException);
    await expect(merge).rejects.toThrow('a config branch merges once');
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('P2: refuses a merge of a feature-x that merged a copied feature-y in, leaving next alone', async () => {
    await mergeOnceThenDropOnNext();
    await buildFeatureY();
    await service.mergeIntoParent(
      { ...featureRequest(), configBranch: 'feature-y' },
      unpushedMerge,
      collector,
    );
    runOn('feature-x', ['merge', '--quiet', '--no-edit', '-X', 'ours', 'feature-y']);
    const nextBefore = tipOf('next');

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow('a config branch merges once');
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('P4: refuses a merge of a feature-x that merged an uncopied feature-y in, leaking nothing', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');
    await buildFeatureY();
    runOn('feature-x', ['merge', '--quiet', '--no-edit', '-X', 'ours', 'feature-y']);
    const nextBefore = tipOf('next');

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow(ConfigBranchRefusedException);
    expect(tipOf('next')).toBe(nextBefore);
    expect(listFiles('next')).not.toContain('src/ygen.ts');
  });

  it('allows merging integrated/feature-x into feature-x', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');
    await buildFeature([apiFile('v0', 'feature-2')]);
    runOn('feature-x', ['merge', '--quiet', '--no-edit', 'integrated/feature-x']);

    expect(await service.mergeIntoParent(featureRequest(), unpushedMerge, collector)).toBe(true);
    expect(listFiles('next')).toContain(featureFile[0]);
  });

  it('refuses a copy record that cannot be traced, leaving next alone', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');
    runOn('next', [
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'hand copy',
      '--trailer',
      'Stainlex-Config-Branch-Commit: feature-x not-a-commit',
    ]);
    const nextBefore = tipOf('next');

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow('no commit stainlex can find');
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('refuses a merge while feature-x lacks the integrated/feature-x tip, moving nothing', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [featureFile], 'feature custom code');
    git(repositoryPath, ['update-ref', 'refs/heads/feature-x', 'next']);
    const nextBefore = tipOf('next');

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toBeInstanceOf(ConfigBranchRefusedException);
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('refuses a merge while a conflict review is open on the parent', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    const previousGenerated = tipOf('generated');
    const conflictingCommit = commitOn('generated', [apiFile('v0', 'v2')], 'build 2');
    await conflictReview.open(repositoryPath, 'next', {
      previousGenerated,
      conflictingCommit,
      conflictingPaths: ['src/api.ts'],
      isMergeVetFailure: false,
    });

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toBeInstanceOf(ConfigBranchRefusedException);
  });

  it('a conflicting merge into next moves nothing and names the paths', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    commitOn('feature-x', [apiFile('branch', 'feature')], 'feature edits line 1');
    commitOn('next', [apiFile('next-edit', 'v0')], 'next edits line 1');
    const nextBefore = tipOf('next');

    const merge = service.mergeIntoParent(featureRequest(), unpushedMerge, collector);

    await expect(merge).rejects.toBeInstanceOf(ConfigBranchConflictException);
    await expect(merge).rejects.toMatchObject({ conflictingPaths: ['src/api.ts'] });
    const message = await merge.catch((error: unknown) => String(error));
    expect(message).toContain('git diff --binary ');
    expect(message).toContain('git apply --3way');
    expect(message).toContain(
      `--trailer 'Stainlex-Config-Branch-Commit: feature-x ${tipOf('feature-x')}'`,
    );
    expect(message).toContain("Never merge 'feature-x' itself");
    expect(tipOf('next')).toBe(nextBefore);
  });

  it('a conflicting codegen/feature-x commit moves nothing on integrated/feature-x', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    const integratedBefore = tipOf('integrated/feature-x');

    const conflicting = buildFeature([apiFile('generated-edit', 'feature')]);

    await expect(conflicting).rejects.toBeInstanceOf(ConfigBranchConflictException);
    await expect(conflicting).rejects.toThrow('Nothing moved.');
    expect(tipOf('integrated/feature-x')).toBe(integratedBefore);
  });

  it('lands a conflict the AST merge settles on integrated/feature-x and says so', async () => {
    await buildFeature([clientFile('')]);
    commitOn('integrated/feature-x', [clientFile('\n\n  custom(): void {}')], 'custom method');
    const names = await service.prepare(featureRequest());
    const conflicting = commitOn(
      names.codegenBranch,
      [clientFile('\n\n  list(): void {}')],
      'build 2',
    );
    const checkSpy = vi.spyOn(invariant, 'check');
    resetCollector();

    await service.integrate(featureRequest(), conflicting, passingCheck, collector);

    expect(git(repositoryPath, ['show', 'integrated/feature-x:src/client.ts'])).toBe(
      clientFile('\n\n  list(): void {}\n\n  custom(): void {}')[1].trim(),
    );
    expect(listCodes()).toEqual(['Repo/SemanticMergeApplied']);
    expect(checkSpy).toHaveBeenCalledWith(
      expect.objectContaining({ resolvedPaths: ['src/client.ts'] }),
      collector,
    );
  });

  it('records no note for a pick that does not land: one unsettled file leaves all of it out', async () => {
    await buildFeature([clientFile(''), apiFile('v0', 'feature')]);
    commitOn('integrated/feature-x', [clientFile('\n\n  custom(): void {}')], 'custom method');
    const names = await service.prepare(featureRequest());
    const conflicting = commitOn(
      names.codegenBranch,
      [clientFile('\n\n  list(): void {}'), apiFile('generated-edit', 'feature')],
      'build 2',
    );
    const integratedBefore = tipOf('integrated/feature-x');
    resetCollector();

    const integrate = service.integrate(featureRequest(), conflicting, passingCheck, collector);

    await expect(integrate).rejects.toBeInstanceOf(ConfigBranchConflictException);
    expect(tipOf('integrated/feature-x')).toBe(integratedBefore);
    expect(listCodes()).toEqual([]);
  });

  it('a pick conflict after earlier picks landed says exactly what moved', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    const names = await service.prepare(featureRequest());
    const landed = commitOn(
      names.codegenBranch,
      [['src/extra.ts', 'export const x = 1;\n']],
      'clean',
    );
    const conflicting = commitOn(
      names.codegenBranch,
      [apiFile('generated-edit', 'feature')],
      'conflict',
    );

    const message = await service
      .integrate(featureRequest(), conflicting, passingCheck, collector)
      .catch((error: unknown) => String(error));

    expect(message).toContain(`Picking generated commit ${conflicting}`);
    expect(message).toContain(
      `The 1 commit(s) before it landed on 'integrated/feature-x' (up to ${landed})`,
    );
    expect(message).toContain("and 'feature-x' was fast-forwarded with them");
    expect(message).toContain(`--trailer 'Stainlex-Generated-Commit: ${conflicting}'`);
    expect(message).toContain('remove that worktree (git worktree remove) or detach it');
    expect(message).not.toContain('merge commit');
    expect(git(repositoryPath, ['show', 'integrated/feature-x:src/extra.ts'])).toBe(
      'export const x = 1;',
    );
    expect(tipOf('feature-x')).toBe(tipOf('integrated/feature-x'));
  });

  it('refuses a config branch name git does not accept, such as one with a space', async () => {
    const request = { ...featureRequest(), configBranch: 'feature x' };

    const prepare = service.prepare(request);

    await expect(prepare).rejects.toBeInstanceOf(ConfigBranchRefusedException);
    await expect(prepare).rejects.toThrow('git check-ref-format --branch');
  });

  it.each(['-x', '--help', '-'])(
    'refuses a config branch name that starts with a dash, so git never reads it as an option: %s',
    async (configBranch) => {
      const prepare = service.prepare({ ...featureRequest(), configBranch });

      await expect(prepare).rejects.toBeInstanceOf(ConfigBranchRefusedException);
      await expect(prepare).rejects.toThrow('git check-ref-format --branch');
    },
  );

  it.each(['integrated/next', 'main', 'next'])(
    'refuses a config branch named like a branch stainlex owns: %s',
    async (configBranch) => {
      const request = { ...featureRequest(), configBranch };

      await expect(service.prepare(request)).rejects.toBeInstanceOf(ConfigBranchRefusedException);
    },
  );
});

describe('ConfigBranchService copy records', () => {
  it.each([
    [
      'a record mid-message, as in a forge squash body',
      (record: string): string =>
        `hand copy (#12)\n\n* copy feature-x\n\nStainlex-Config-Branch-Commit: ${record}\n\n` +
        '* fix typo\n\nCo-authored-by: A <a@b.invalid>',
    ],
    [
      'a record with a lowercase key',
      (record: string): string => `hand copy\n\nstainlex-config-branch-commit: ${record}`,
    ],
    [
      'an indented record, as in the message git merge --squash writes',
      (record: string): string =>
        'Squashed commit of the following:\n\ncommit 0123abc\nAuthor: A <a@b.invalid>\n\n' +
        `    hand copy\n\n    Stainlex-Config-Branch-Commit: ${record}\n`,
    ],
    [
      'a record behind a list marker',
      (record: string): string =>
        `hand copy (#12)\n\n* Stainlex-Config-Branch-Commit: ${record}\n* fix typo`,
    ],
    [
      'a record behind a quote marker',
      (record: string): string => `re-land\n\n> Stainlex-Config-Branch-Commit: ${record}`,
    ],
    [
      'a record in lines split by a bare CR',
      (record: string): string => `hand copy\r\rStainlex-Config-Branch-Commit: ${record}\r`,
    ],
    [
      'a record whose whole value is folded onto the next line',
      (record: string): string => `hand copy\n\nStainlex-Config-Branch-Commit:\n    ${record}\n`,
    ],
    [
      'a record whose commit is folded onto the next line',
      (record: string): string =>
        `hand copy\n\nStainlex-Config-Branch-Commit: ${record.replace(' ', '\n ')}\n`,
    ],
  ])(
    'S1: refuses a re-merge whose copy carries %s, leaving the deleted file deleted',
    async (_shape, relandedMessage) => {
      const nextBefore = await mergeOnceThenRelandAs(relandedMessage);

      await expect(
        service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
      ).rejects.toThrow('a config branch merges once');
      expect(tipOf('next')).toBe(nextBefore);
      expect(listFiles('next')).not.toContain(featureFile[0]);
    },
  );

  it.each([
    ['an empty record', 'docs\n\nStainlex-Config-Branch-Commit:\n\nmore text', true],
    [
      'a folded record naming a placeholder',
      "docs: explain the trailer\n\nStainlex-Config-Branch-Commit:\n    <B> <B's tip>",
      false,
    ],
    [
      'a prose mention naming another branch',
      'docs: the Stainlex-Config-Branch-Commit: feature-y trailer is written by stainlex',
      false,
    ],
  ])(
    'L1: %s on next does not block a first merge of feature-x',
    async (_shape, message, isUnreadable) => {
      runOn('next', ['commit', '--quiet', '--allow-empty', '-m', message]);
      const recordCommit = tipOf('next');
      await buildFeature([apiFile('v0', 'feature')]);
      commitOn('feature-x', [featureFile], 'feature custom code');

      expect(await service.mergeIntoParent(featureRequest(), unpushedMerge, collector)).toBe(true);

      expect(listFiles('next')).toContain(featureFile[0]);
      const warnings = collector
        .list()
        .filter(({ code }) => code === 'Repo/ConfigBranchRecordUnreadable');
      expect(warnings.map(({ message: text }) => text.includes(recordCommit))).toEqual(
        isUnreadable ? [true] : [],
      );
    },
  );

  it.each([
    ['grep.patternType', 'fixed'],
    ['i18n.logOutputEncoding', 'UTF-16'],
  ])('M2: finds the copy record whatever the repository sets for %s', async (key, value) => {
    git(repositoryPath, ['config', key, value]);
    const nextBefore = await mergeOnceThenDropOnNext();

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow('a config branch merges once');
    expect(tipOf('next')).toBe(nextBefore);
    expect(listFiles('next')).not.toContain(featureFile[0]);
  });

  it('M1: refuses an already-merged feature-x as merged before it asks for the integrated tip', async () => {
    await mergeOnceThenDropOnNext();
    await buildFeature([apiFile('v0', 'feature-2')]);
    const nextBefore = tipOf('next');

    await expect(
      service.mergeIntoParent(featureRequest(), unpushedMerge, collector),
    ).rejects.toThrow('a config branch merges once');
    expect(tipOf('next')).toBe(nextBefore);
  });
});

describe('ConfigBranchService post-merge vetting (569-W)', () => {
  /**
   * Commits generated output on `codegen/feature-x` after a first build, and integrates it with a
   * check.
   *
   * @param builds - each later build's generated files, committed in order.
   * @param check - the type check every pick passes before it lands.
   * @returns the integration, and the last commit queued.
   */
  async function integrateChecked(
    builds: ReadonlyArray<ReadonlyArray<[string, string]>>,
    check: IIntegratedTreeCheck,
  ): Promise<{ integration: Promise<boolean>; queued: string }> {
    const names = await service.prepare(featureRequest());
    const queued = builds.map((files, index) => commitOn(names.codegenBranch, files, `b${index}`));
    resetCollector();
    const integration = service.integrate(
      featureRequest(),
      queued.at(-1) ?? null,
      check,
      collector,
    );
    return { integration, queued: queued.at(-1) ?? '' };
  }

  it('a clean pick that breaks the custom code does not land: configBranchConflict names the flagged file', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    const integratedBefore = tipOf('integrated/feature-x');
    const configBefore = tipOf('feature-x');

    const { integration, queued } = await integrateChecked(
      [[apiFile('v0', 'renamed')]],
      new ScriptedTreeCheck(),
    );
    const message = await integration.catch((error: unknown) => error);

    expect(message).toBeInstanceOf(ConfigBranchConflictException);
    expect(String(message)).toContain(`Picking generated commit ${queued}`);
    expect(String(message)).toContain(
      `merges cleanly but fails the type check in ${customFile[0]}`,
    );
    expect(String(message)).toContain('fix the flagged files, custom code included');
    expect(listCodes()).toEqual(['Repo/MergeVetFailed']);
    const [vetFailure] = collector.list();
    expect(vetFailure?.message).toContain(
      'the commit does not land and the queue stops there (ON-61: a config branch opens no review)',
    );
    expect(vetFailure?.message).not.toContain('conflict review instead of landing');
    expect(vetFailure?.fix).toContain('configBranchConflict');
    expect(vetFailure?.fix).toContain(`onto 'integrated/feature-x'`);
    expect(vetFailure?.fix).not.toContain('integrated--merge-conflict');
    expect(tipOf('integrated/feature-x')).toBe(integratedBefore);
    expect(tipOf('feature-x')).toBe(configBefore);
  });

  it('lands a pick on a tree that already fails, with one Warning for the run', async () => {
    await buildFeature([apiFile('v0', 'feature')]);

    const { integration } = await integrateChecked(
      [[apiFile('v0', 'second')], [apiFile('v0', 'third')]],
      new ScriptedTreeCheck(true),
    );

    expect(await integration).toBe(true);
    expect(listCodes()).toEqual(['Repo/MergeVetAlreadyFailing']);
    expect(git(repositoryPath, ['show', 'integrated/feature-x:src/api.ts'])).toContain("'third'");
  });

  it('sets integrated/feature-x back when the check cannot run mid-queue, and rethrows', async () => {
    await buildFeature([apiFile('v0', 'feature')]);
    const integratedBefore = tipOf('integrated/feature-x');

    const { integration } = await integrateChecked(
      [[['src/extra.ts', 'export const x = 1;\n']], [apiFile('v0', 'throws')]],
      new ScriptedTreeCheck(),
    );

    await expect(integration).rejects.toThrow('the check timed out');
    expect(tipOf('integrated/feature-x')).toBe(integratedBefore);
  });
});
