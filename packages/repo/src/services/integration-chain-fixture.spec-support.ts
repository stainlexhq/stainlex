import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { expect } from 'vitest';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';

import type { ICustomCodeInvariantOutcome } from '../interfaces/i-custom-code-invariant-outcome.js';
import type { IIntegratedTreeCheckOutcome } from '../interfaces/i-integrated-tree-check-outcome.js';
import type { IIntegrationChainRequest } from '../interfaces/i-integration-chain-request.js';
import type { IIntegratedTreeCheck } from '../ports/integrated-tree-check.port.js';
import { gitIdentityEnvironment } from '../constants/git-identity.constant.js';
import { mergeGrammarSources } from '../constants/merge-grammar-sources.constant.js';
import { ConfigBranchResolutionService } from './config-branch-resolution.service.js';
import { ConflictResolutionService } from './conflict-resolution.service.js';
import { ConflictReviewService } from './conflict-review.service.js';
import { CustomCodeInvariantService } from './custom-code-invariant.service.js';
import { GeneratedBranchService } from './generated-branch.service.js';
import { GitBranchService } from './git-branch.service.js';
import {
  commitFiles,
  createRepository,
  git,
  gitExecutable,
  RecordingProcessRunner,
} from './git-fixture.spec-support.js';
import { GitRepositoryService } from './git-repository.service.js';
import { UnreachableGo } from './go-merge.spec-support.js';
import { IntegrationChainService } from './integration-chain.service.js';
import { LocalGitHost } from './local.git-host.js';
import { MergeChainService } from './merge-chain.service.js';

/** The custom file, which no generated commit touches. */
export const customFile: [string, string] = ['src/lib/custom.ts', 'export const custom = true;\n'];

/**
 * The generated file: line 1 is the one the custom code also edits, line 6 is the generator's alone,
 * and four lines lie between, so git merges an edit of one beside an edit of the other.
 *
 * @param firstLine - line 1's marker.
 * @param lastLine - line 6's marker.
 * @returns the file's content.
 */
export function apiFile(firstLine: string, lastLine: string): [string, string] {
  const filler = [
    'export const b = 2;',
    'export const c = 3;',
    'export const d = 4;',
    'export const e = 5;',
  ];
  return [
    'src/api.ts',
    [`export const a = '${firstLine}';`, ...filler, `export const f = '${lastLine}';`, ''].join(
      '\n',
    ),
  ];
}

export let scratchDirectory: string;
export let remotePath: string;
export let repositoryPath: string;
export let firstGenerated: string;
export let printed: string[];
export let runner: RecordingProcessRunner;
export let collector: DiagnosticCollector;
export let service: IntegrationChainService;

/**
 * Commits files on a branch of the clone, then returns to `main`.
 *
 * @param branch - the branch that receives the commit.
 * @param files - each file's path and content.
 * @param message - the commit message.
 * @returns the new commit.
 */
export function commitOn(
  branch: string,
  files: ReadonlyArray<[string, string]>,
  message: string,
): string {
  git(repositoryPath, ['checkout', '--quiet', branch]);
  const commit = commitFiles(repositoryPath, files, message);
  git(repositoryPath, ['checkout', '--quiet', 'main']);
  return commit;
}

/**
 * A type check every tree passes, so post-merge vetting lands each merged pick (task 570-V).
 */
export class PassingTreeCheck implements IIntegratedTreeCheck {
  /** {@inheritDoc IIntegratedTreeCheck.check} */
  check(): Promise<IIntegratedTreeCheckOutcome> {
    return Promise.resolve({
      isPassed: true,
      command: 'tsc --noEmit',
      outputExcerpt: '',
      flaggedPaths: [],
      errors: [],
      unresolvedModuleErrors: [],
      isUnresolvedImportCascading: false,
      isCheckedAgainstDependency: false,
      treeModuleNames: [],
    });
  }
}

/**
 * The invariant of a run that stops (a crash, Ctrl-C, a CI timeout) after the resume fast-forwarded
 * the integrated branch and picked the queue, and before the review was checked or closed.
 */
export class InterruptedInvariant extends CustomCodeInvariantService {
  readonly interruption = new Error('interrupted before the invariant');

  override check(): Promise<ICustomCodeInvariantOutcome> {
    return Promise.reject(this.interruption);
  }
}

/**
 * Builds the chain over the real git services and a `LocalGitHost` that records what it prints.
 *
 * @param invariant - makes the invariant to use instead of the real one.
 * @returns the service.
 */
export function createService(
  invariant?: (git: GitRepositoryService) => CustomCodeInvariantService,
): IntegrationChainService {
  const repositoryService = new GitRepositoryService(runner, gitExecutable);
  const branches = new GitBranchService(runner, gitExecutable);
  const parts = {
    git: repositoryService,
    branches,
    generatedBranchService: new GeneratedBranchService(runner, gitExecutable),
    mergeChain: new MergeChainService(repositoryService),
    invariant: invariant?.(repositoryService) ?? new CustomCodeInvariantService(repositoryService),
    conflictReview: new ConflictReviewService(
      repositoryService,
      branches,
      new LocalGitHost((line) => printed.push(line)),
    ),
  };
  return new IntegrationChainService(
    parts,
    new ConfigBranchResolutionService(
      parts,
      new ConflictResolutionService(mergeGrammarSources, new UnreachableGo(), new UnreachableGo()),
    ),
  );
}

/**
 * The chain request for one run on `next`, pushing to the bare remote.
 *
 * @param overrides - the fields this run changes.
 * @returns the request.
 */
export function chainRequest(
  overrides: Partial<IIntegrationChainRequest> = {},
): IIntegrationChainRequest {
  return {
    repositoryPath,
    target: 'typescript',
    integratedBranch: 'next',
    committedGenerated: null,
    isPushing: true,
    isResuming: false,
    treeCheck: new PassingTreeCheck(),
    ...overrides,
  };
}

/**
 * Lands one build: a commit on `generated`, then the chain, as `build --integrate --push` does.
 *
 * @param files - the build's changed files.
 * @param message - its commit message.
 * @returns the generated commit.
 */
export async function build(
  files: ReadonlyArray<[string, string]>,
  message: string,
): Promise<string> {
  const commit = commitOn('generated', files, message);
  await service.integrate(chainRequest({ committedGenerated: commit }), collector);
  return commit;
}

/**
 * Merges the review on the "forge": a second clone of the remote merges `generated--merge-conflict`
 * into `integrated--merge-conflict`, resolves with the given files, and pushes; the SDK clone then
 * fetches.
 *
 * @param resolution - the files as the human resolves them.
 * @param deletedPaths - files the human's resolution deletes.
 * @returns the merge commit.
 */
export function mergeReviewOnForge(
  resolution: ReadonlyArray<[string, string]>,
  deletedPaths: readonly string[] = [],
): string {
  const human = join(scratchDirectory, 'human');
  git(scratchDirectory, ['clone', '--quiet', remotePath, human]);
  git(human, ['checkout', '--quiet', 'integrated--merge-conflict']);
  const merge = spawnSync(gitExecutable, ['merge', '--quiet', 'origin/generated--merge-conflict'], {
    cwd: human,
    encoding: 'utf8',
    env: {
      GIT_AUTHOR_NAME: 'human',
      GIT_AUTHOR_EMAIL: 'h@example.invalid',
      GIT_COMMITTER_NAME: 'human',
      GIT_COMMITTER_EMAIL: 'h@example.invalid',
    },
  });
  expect(merge.status).toBe(1);
  for (const [path, content] of resolution) {
    mkdirSync(dirname(join(human, path)), { recursive: true });
    writeFileSync(join(human, path), content);
  }
  for (const path of deletedPaths) {
    git(human, ['rm', '--quiet', path]);
  }
  git(human, ['add', '--all']);
  git(human, ['commit', '--quiet', '--no-edit']);
  git(human, ['push', '--quiet', 'origin', 'integrated--merge-conflict']);
  git(repositoryPath, ['fetch', '--quiet', 'origin']);
  return git(human, ['rev-parse', 'HEAD']);
}

/**
 * Clones the bare remote, as a second person or CI would.
 *
 * @param name - the clone's directory name under the scratch directory.
 * @returns its path.
 */
export function cloneRemote(name: string): string {
  const clone = join(scratchDirectory, name);
  git(scratchDirectory, ['clone', '--quiet', remotePath, clone]);
  return clone;
}

/**
 * Pushes a custom commit onto `origin/next` from another clone, and moves the SDK clone's `next`
 * to it, as a fetch and a fast-forward would: custom code that reached `next` while a review is open.
 *
 * @param human - the other clone.
 * @param path - the custom file's path.
 * @returns the custom commit.
 */
export function pushCustomCommitOnNext(human: string, path: string): string {
  git(human, ['checkout', '--quiet', 'next']);
  git(human, ['pull', '--quiet', '--ff-only', 'origin', 'next']);
  const commit = commitFiles(human, [[path, 'export const added = 1;\n']], `custom ${path}`);
  git(human, ['push', '--quiet', 'origin', 'next']);
  git(repositoryPath, ['fetch', '--quiet', 'origin']);
  git(repositoryPath, ['update-ref', 'refs/heads/next', 'refs/remotes/origin/next']);
  return commit;
}

/**
 * Resolves the review from another clone, optionally merging `origin/next` into it too, pushes it,
 * and fetches into the SDK clone.
 *
 * @param human - the other clone.
 * @param resolution - the files as the human resolves them; empty when the review is already
 *   resolved and only `origin/next` is merged in.
 * @param isMergingNext - also merge `origin/next`, as the resume's refusal asks.
 * @returns the review branch's new tip.
 */
export function resolveOnForge(
  human: string,
  resolution: ReadonlyArray<[string, string]>,
  isMergingNext: boolean,
): string {
  git(human, ['fetch', '--quiet', 'origin']);
  git(human, ['checkout', '--quiet', 'integrated--merge-conflict']);
  spawnSync(gitExecutable, ['merge', '--quiet', 'origin/generated--merge-conflict'], {
    cwd: human,
    env: { ...gitIdentityEnvironment },
    encoding: 'utf8',
  });
  for (const [path, content] of resolution) {
    writeFileSync(join(human, path), content);
  }
  if (resolution.length > 0) {
    git(human, ['add', '--all']);
    git(human, ['commit', '--quiet', '--no-edit']);
  }
  if (isMergingNext) {
    git(human, ['merge', '--quiet', '--no-edit', 'origin/next']);
  }
  git(human, ['push', '--quiet', 'origin', 'integrated--merge-conflict']);
  git(repositoryPath, ['fetch', '--quiet', 'origin']);
  return git(human, ['rev-parse', 'HEAD']);
}

/**
 * Tells whether a commit is on a branch of the SDK clone.
 *
 * @param commit - the commit.
 * @param branch - the branch.
 * @returns whether the branch contains it.
 */
export function isOnBranch(commit: string, branch: string): boolean {
  return (
    spawnSync(gitExecutable, ['merge-base', '--is-ancestor', commit, branch], {
      cwd: repositoryPath,
    }).status === 0
  );
}

/**
 * Lists the branches the bare remote holds.
 *
 * @returns their names, sorted.
 */
export function listRemoteBranches(): string[] {
  return git(remotePath, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])
    .split('\n')
    .sort();
}

/**
 * Lists the generated commits `next`'s first-parent chain names, newest first.
 *
 * @returns each `Stainlex-Generated-Commit` value in order.
 */
export function listIntegratedTrailers(): string[] {
  const printedTrailers = git(repositoryPath, [
    'log',
    '--first-parent',
    '--format=%(trailers:key=Stainlex-Generated-Commit,valueonly)',
    'next',
  ]);
  return printedTrailers.split('\n').filter((line) => line !== '');
}

/**
 * Deletes `next` from the clone and the remote, and prunes its remote-tracking ref: a new SDK.
 */
export function deleteNext(): void {
  git(repositoryPath, ['branch', '--delete', '--force', 'next']);
  git(repositoryPath, ['push', '--quiet', 'origin', '--delete', 'next']);
  git(repositoryPath, ['fetch', '--quiet', '--prune', 'origin']);
}

/**
 * Checks every push the runner recorded: none has a `+` refspec or a blind `--force`, and the one
 * force flag allowed is a lease on an exact tip that goes with `--delete` (a compare-and-swap
 * delete of a review branch).
 */
export function assertNoBlindForce(): void {
  const pushes = runner.requests.filter((request) => request.args.includes('push'));
  for (const { args } of pushes) {
    expect(args.some((argument) => argument.startsWith('+'))).toBe(false);
    for (const argument of args.filter((candidate) => candidate.startsWith('--force'))) {
      expect(argument).toMatch(/^--force-with-lease=refs\/heads\/[^:]+:[0-9a-f]{40}$/);
      expect(args).toContain('--delete');
    }
  }
}

/**
 * Lists the codes the collector holds.
 *
 * @returns the codes in the collector's order.
 */
export function listCodes(): string[] {
  return collector.list().map(({ code }) => code);
}
/**
 * Starts the collector afresh, so a spec reads only the diagnostics of the runs that follow.
 */
export function resetCollector(): void {
  collector = new DiagnosticCollector(diagnosticCatalogue);
}

/**
 * Creates the bare remote, which refuses non-fast-forward pushes as a protected forge branch does.
 *
 * @returns its path.
 */
function createBareRemote(): string {
  const remote = join(scratchDirectory, 'remote.git');
  mkdirSync(remote);
  git(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
  git(remote, ['config', 'receive.denyNonFastForwards', 'true']);
  return remote;
}

/**
 * Builds the fixture every chain spec starts from: a bare remote that refuses non-fast-forwards, and
 * an SDK clone with `main`, `generated` and a `next` that carries custom code, all pushed.
 */
export function setUpChainFixture(): void {
  scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-integration-chain-spec-'));
  remotePath = createBareRemote();
  repositoryPath = createRepository(scratchDirectory, 'sdk', 'main', [apiFile('v0', 'v0')]);
  firstGenerated = git(repositoryPath, ['rev-parse', 'HEAD']);
  git(repositoryPath, ['branch', 'generated']);
  git(repositoryPath, ['branch', 'next']);
  commitOn('next', [customFile, apiFile('custom', 'v0')], 'custom code');
  git(repositoryPath, ['remote', 'add', 'origin', remotePath]);
  git(repositoryPath, ['push', '--quiet', 'origin', 'main', 'generated', 'next']);
  printed = [];
  runner = new RecordingProcessRunner();
  resetCollector();
  service = createService();
}

/**
 * Removes the fixture's scratch directory.
 */
export function tearDownChainFixture(): void {
  rmSync(scratchDirectory, { recursive: true, force: true });
}
