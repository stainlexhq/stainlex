import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';

import { ConflictReviewMismatchException } from '../exceptions/conflict-review-mismatch.exception.js';
import { ConflictReviewNotResumableException } from '../exceptions/conflict-review-not-resumable.exception.js';
import { IntegrateRepoInvalidException } from '../exceptions/integrate-repo-invalid.exception.js';
import { IntegrationBaseNotFoundException } from '../exceptions/integration-base-not-found.exception.js';
import type { ICustomCodeInvariantOutcome } from '../interfaces/i-custom-code-invariant-outcome.js';
import type { ICustomCodeInvariantRequest } from '../interfaces/i-custom-code-invariant-request.js';
import { CustomCodeInvariantService } from './custom-code-invariant.service.js';
import { commitFiles, git } from './git-fixture.spec-support.js';
import type { IntegrationChainService } from './integration-chain.service.js';
import {
  apiFile,
  assertNoBlindForce,
  build,
  chainRequest,
  cloneRemote,
  collector,
  commitOn,
  createService,
  customFile,
  deleteNext,
  firstGenerated,
  InterruptedInvariant,
  isOnBranch,
  listCodes,
  listIntegratedTrailers,
  listRemoteBranches,
  mergeReviewOnForge,
  printed,
  pushCustomCommitOnNext,
  remotePath,
  repositoryPath,
  resetCollector,
  resolveOnForge,
  runner,
  scratchDirectory,
  service,
  setUpChainFixture,
  tearDownChainFixture,
} from './integration-chain-fixture.spec-support.js';

beforeEach(setUpChainFixture);

afterEach(tearDownChainFixture);

describe('IntegrationChainService', () => {
  it('lands a clean generated commit on next and pushes both branches, fast-forward only', async () => {
    const generated = await build([apiFile('v0', 'v1')], 'build 1');

    expect(listCodes()).toEqual([]);
    expect(listIntegratedTrailers()).toEqual([generated]);
    expect(git(repositoryPath, ['show', 'next:src/api.ts'])).toBe(
      apiFile('custom', 'v1')[1].trim(),
    );
    expect(git(remotePath, ['rev-parse', 'next'])).toBe(git(repositoryPath, ['rev-parse', 'next']));
    expect(git(remotePath, ['rev-parse', 'generated'])).toBe(generated);
    const pushes = runner.requests.filter((request) => request.args.includes('push'));
    expect(pushes.length).toBeGreaterThan(0);
    for (const request of pushes) {
      expect(request.args.some((argument) => /^--force|^\+/.test(argument))).toBe(false);
    }
  });

  it('opens a review whose merge base is the previous generated commit when the queue stops partway', async () => {
    const clean = commitOn('generated', [apiFile('v0', 'v1')], 'build 1');
    const conflicting = commitOn('generated', [apiFile('v2', 'v1')], 'build 2');

    await service.integrate(chainRequest({ committedGenerated: conflicting }), collector);

    expect(listIntegratedTrailers()).toEqual([clean]);
    expect(git(repositoryPath, ['rev-parse', 'generated'])).toBe(conflicting);
    expect(git(repositoryPath, ['rev-parse', 'generated--merge-conflict'])).toBe(conflicting);
    expect(
      git(repositoryPath, [
        'merge-base',
        'generated--merge-conflict',
        'integrated--merge-conflict',
      ]),
    ).toBe(clean);
    expect(listRemoteBranches()).toEqual([
      'generated',
      'generated--merge-conflict',
      'integrated--merge-conflict',
      'main',
      'next',
    ]);
    const [opened] = collector.list();
    expect(opened).toMatchObject({
      code: 'Repo/ConflictPrOpened',
      severity: DiagnosticSeverity.warning,
      target: 'typescript',
      location: { spec: null, config: null, surface: null },
    });
    expect(opened?.message).toBe(
      `Generated commit ${conflicting} conflicts with custom code on 'next' in src/api.ts; a review from 'generated--merge-conflict' into 'integrated--merge-conflict' is open, and integration is paused until it merges.`,
    );
    expect(collector.list()).toHaveLength(1);
    expect(printed.join('\n')).toContain(
      'generated--merge-conflict (to merge) into integrated--merge-conflict',
    );
  });

  it("the resolution merge's first parent is the integrated tip", async () => {
    const integratedTip = git(repositoryPath, ['rev-parse', 'next']);
    await build([apiFile('v1', 'v0')], 'build 1');
    const openingMerge = git(repositoryPath, ['rev-parse', 'integrated--merge-conflict']);

    const resolution = mergeReviewOnForge([apiFile('v1 custom', 'v0')]);

    expect(git(repositoryPath, ['rev-parse', `${openingMerge}^1`])).toBe(integratedTip);
    expect(git(repositoryPath, ['rev-parse', `${openingMerge}^2`])).toBe(firstGenerated);
    expect(git(repositoryPath, ['rev-parse', `${resolution}^1`])).toBe(openingMerge);
  });

  it('queues two paused builds and lands both in order after the review merges, without reopening it', async () => {
    const conflicting = await build([apiFile('v1', 'v0')], 'build 1');
    const nextWhilePaused = git(repositoryPath, ['rev-parse', 'next']);
    const second = await build([apiFile('v1', 'v2')], 'build 2');
    const third = await build(
      [apiFile('v1', 'v2'), ['src/b.ts', 'export const b = 1;\n']],
      'build 3',
    );

    expect(listCodes()).toEqual([
      'Repo/ConflictPrOpened',
      'Repo/IntegrationPaused',
      'Repo/IntegrationPaused',
    ]);
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextWhilePaused);
    expect(git(remotePath, ['rev-parse', 'generated'])).toBe(third);

    const resolution = mergeReviewOnForge([apiFile('v1 custom', 'v0')]);
    resetCollector();
    await service.integrate(chainRequest(), collector);

    expect(listCodes()).toEqual([]);
    expect(listIntegratedTrailers().slice(0, 3)).toEqual([third, second, conflicting]);
    expect(git(repositoryPath, ['rev-parse', 'next~2'])).toBe(resolution);
    expect(git(repositoryPath, ['show', 'next:src/api.ts'])).toBe(
      apiFile('v1 custom', 'v2')[1].trim(),
    );
    expect(git(repositoryPath, ['rev-parse', 'generated'])).toBe(third);
    expect(git(repositoryPath, ['branch', '--list', '*--merge-conflict'])).toBe('');
    expect(listRemoteBranches()).toEqual(['generated', 'main', 'next']);
    expect(git(remotePath, ['rev-parse', 'next'])).toBe(git(repositoryPath, ['rev-parse', 'next']));
    assertNoBlindForce();

    const nextAfter = git(repositoryPath, ['rev-parse', 'next']);
    await service.integrate(chainRequest(), collector);

    expect(listCodes()).toEqual([]);
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextAfter);
  });

  it('resumes when the forge already deleted the merged review branch, and drops the stale tracking ref', async () => {
    await build([apiFile('v1', 'v0')], 'build 1');
    mergeReviewOnForge([apiFile('v1 custom', 'v0')]);
    git(remotePath, ['branch', '--delete', '--force', 'generated--merge-conflict']);
    resetCollector();

    await service.integrate(chainRequest({ isResuming: true }), collector);

    expect(listCodes()).toEqual([]);
    expect(listRemoteBranches()).toEqual(['generated', 'main', 'next']);
    expect(git(repositoryPath, ['branch', '--remotes', '--list', '*--merge-conflict'])).toBe('');
  });

  it('fails under --resume while the review is unmerged, and moves nothing', async () => {
    await build([apiFile('v1', 'v0')], 'build 1');
    const nextBefore = git(repositoryPath, ['rev-parse', 'next']);

    await expect(
      service.integrate(chainRequest({ isResuming: true }), collector),
    ).rejects.toBeInstanceOf(ConflictReviewNotResumableException);

    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(listRemoteBranches()).toContain('integrated--merge-conflict');
  });

  it('holds on a custom hunk the resolution dropped: the Fatal, the refs reset, nothing pushed', async () => {
    await build([apiFile('v1', 'v0')], 'build 1');
    const nextBefore = git(repositoryPath, ['rev-parse', 'next']);
    const resolution = mergeReviewOnForge([apiFile('v1 custom', 'v0')], [customFile[0]]);
    resetCollector();

    await service.integrate(chainRequest(), collector);

    expect(collector.list()).toMatchObject([
      { code: 'Repo/CustomCodeChanged', severity: DiagnosticSeverity.fatal },
    ]);
    expect(collector.list()[0]?.message).toBe(
      "The integration changed custom code in src/lib/custom.ts; the local 'generated' and 'next' branches are reset to their previous commits and nothing is pushed. A conflict review resolves conflicts only: move any other change onto 'next'.",
    );
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(git(remotePath, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(git(remotePath, ['rev-parse', 'integrated--merge-conflict'])).toBe(resolution);
    expect(git(repositoryPath, ['branch', '--list', 'integrated--merge-conflict'])).not.toBe('');
  });

  it('refuses to resume while a conflict branch is checked out, before anything moves', async () => {
    await build([apiFile('v1', 'v0')], 'build 1');
    mergeReviewOnForge([apiFile('v1 custom', 'v0')]);
    const nextBefore = git(repositoryPath, ['rev-parse', 'next']);
    git(repositoryPath, ['checkout', '--quiet', 'generated--merge-conflict']);

    await expect(service.integrate(chainRequest(), collector)).rejects.toBeInstanceOf(
      ConflictReviewNotResumableException,
    );

    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextBefore);
  });

  it('starts a missing integrated branch at the generated commit and integrates nothing (ON-42)', async () => {
    deleteNext();

    const generated = await build([apiFile('v0', 'v1')], 'build 1');

    expect(collector.list()).toMatchObject([
      {
        code: 'Repo/IntegratedBranchStarted',
        severity: DiagnosticSeverity.note,
        target: 'typescript',
        location: { spec: null, config: null, surface: null },
      },
    ]);
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(generated);
    expect(git(remotePath, ['rev-parse', 'next'])).toBe(generated);
    expect(git(remotePath, ['rev-parse', 'generated'])).toBe(generated);
  });

  it("refuses an integrated branch that shares no history with generated, naming 'stainlex adopt' (ON-42)", async () => {
    git(repositoryPath, ['branch', '--delete', '--force', 'next']);
    const unrelated = git(repositoryPath, ['commit-tree', 'HEAD^{tree}', '-m', 'unrelated']);
    git(repositoryPath, ['branch', 'next', unrelated]);
    commitOn('generated', [apiFile('v0', 'v1')], 'build 1');

    const refusal = service.integrate(chainRequest(), collector);

    await expect(refusal).rejects.toBeInstanceOf(IntegrationBaseNotFoundException);
    await expect(refusal).rejects.toThrow(/stainlex adopt/);
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(unrelated);
  });

  describe('prepareIntegratedBranch', () => {
    const clone = (
      productionRepo: string | null,
    ): Parameters<IntegrationChainService['prepareIntegratedBranch']>[0] => ({
      target: 'typescript',
      outputPath: repositoryPath,
      productionRepo,
    });

    it('picks next, creating the local branch from origin/next when only that exists', async () => {
      git(repositoryPath, ['branch', '--delete', '--force', 'next']);

      await expect(service.prepareIntegratedBranch(clone('acme/sdk'), 'main')).resolves.toBe(
        'next',
      );

      expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(
        git(remotePath, ['rev-parse', 'next']),
      );
    });

    it('falls back to the release branch it is given before a first release', async () => {
      git(repositoryPath, ['branch', 'release', firstGenerated]);
      git(repositoryPath, ['branch', '--delete', '--force', 'next']);
      git(repositoryPath, ['push', '--quiet', 'origin', '--delete', 'next']);
      git(repositoryPath, ['fetch', '--quiet', '--prune', 'origin']);

      await expect(
        service.prepareIntegratedBranch(clone('acme/sdk#release'), 'release'),
      ).resolves.toBe('release');
    });

    it('refuses an integrated branch that is checked out, and says to detach first', async () => {
      deleteNext();

      const refusal = service.prepareIntegratedBranch(clone('acme/sdk'), 'main');

      await expect(refusal).rejects.toBeInstanceOf(IntegrateRepoInvalidException);
      await expect(refusal).rejects.toThrow(/git switch --detach/);
    });

    it('names the release branch for a new SDK that has neither, without creating it (ON-42)', async () => {
      deleteNext();

      await expect(
        service.prepareIntegratedBranch(clone('acme/sdk#release'), 'release'),
      ).resolves.toBe('release');

      expect(git(repositoryPath, ['branch', '--list', 'release'])).toBe('');
    });

    it('names the release branch it is given, not #branch or main: develop for publish.release.branch (F38, M6-H)', async () => {
      deleteNext();

      await expect(service.prepareIntegratedBranch(clone('acme/sdk'), 'develop')).resolves.toBe(
        'develop',
      );
    });
  });
});

describe('IntegrationChainService, resuming and closing a review', () => {
  it('resumes after the human merges next into the review: custom code added while it was open stays (ON-44)', async () => {
    await build([apiFile('v1', 'v0')], 'build 1');
    const human = cloneRemote('human-a');
    const extra = pushCustomCommitOnNext(human, 'src/lib/extra.ts');
    resolveOnForge(human, [apiFile('v1 custom', 'v0')], false);

    await expect(service.integrate(chainRequest(), collector)).rejects.toThrow(
      /merge 'next' into 'integrated--merge-conflict' first/,
    );
    expect(git(repositoryPath, ['for-each-ref', 'refs/stainlex'])).toBe('');

    resolveOnForge(human, [], true);
    resetCollector();
    await service.integrate(chainRequest(), collector);

    expect(listCodes()).toEqual([]);
    expect(isOnBranch(extra, 'next')).toBe(true);
    expect(git(remotePath, ['rev-parse', 'next'])).toBe(git(repositoryPath, ['rev-parse', 'next']));
    expect(listRemoteBranches()).toEqual(['generated', 'main', 'next']);
    expect(git(repositoryPath, ['for-each-ref', 'refs/stainlex'])).toBe('');
  });

  it('still catches a dropped custom hunk on the rerun after an interrupted resume that picked a commit (ON-44)', async () => {
    await build([apiFile('v1', 'v0')], 'build 1');
    const queued = await build([apiFile('v1', 'v2')], 'build 2');
    const openingMerge = git(repositoryPath, ['rev-parse', 'integrated--merge-conflict']);
    const human = cloneRemote('human-b');
    const extra = pushCustomCommitOnNext(human, 'src/lib/extra.ts');
    const recordedTip = git(repositoryPath, ['rev-parse', 'next']);
    resolveOnForge(human, [apiFile('v1 custom', 'v0')], true);
    git(human, ['rm', '--quiet', customFile[0]]);
    git(human, ['commit', '--quiet', '-m', 'the resolution drops custom code']);
    git(human, ['push', '--quiet', 'origin', 'integrated--merge-conflict']);
    git(repositoryPath, ['fetch', '--quiet', 'origin']);

    const interrupted = createService((repository) => new InterruptedInvariant(repository));
    await expect(interrupted.integrate(chainRequest(), collector)).rejects.toThrow('interrupted');
    expect(listIntegratedTrailers()[0]).toBe(queued);
    resetCollector();
    await service.integrate(chainRequest(), collector);

    expect(listCodes()).toEqual(['Repo/CustomCodeChanged']);
    expect(collector.list()[0]?.message).toContain(customFile[0]);
    expect(recordedTip).not.toBe(git(repositoryPath, ['rev-parse', `${openingMerge}^1`]));
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(recordedTip);
    expect(isOnBranch(extra, 'next')).toBe(true);
    expect(git(remotePath, ['rev-parse', 'next'])).toBe(recordedTip);
    expect(listRemoteBranches()).toContain('integrated--merge-conflict');
  });

  it('refuses a stale local review beside a newer fetched remote review, and pushes or deletes nothing (ON-44)', async () => {
    await build([apiFile('v1', 'v0')], 'build 1');
    resolveOnForge(cloneRemote('human-c'), [apiFile('v1 custom', 'v0')], false);
    const ci = cloneRemote('ci');
    git(ci, ['checkout', '--quiet', '--detach']);
    git(ci, ['branch', 'generated', 'origin/generated']);
    git(ci, ['branch', 'next', 'origin/next']);
    git(ci, ['checkout', '--quiet', 'generated']);
    const second = commitFiles(ci, [apiFile('v2', 'v0')], 'build 2');
    git(ci, ['checkout', '--quiet', '--detach']);
    await service.integrate(
      chainRequest({ repositoryPath: ci, committedGenerated: second }),
      new DiagnosticCollector(diagnosticCatalogue),
    );
    git(repositoryPath, ['fetch', '--quiet', 'origin']);
    git(repositoryPath, ['update-ref', 'refs/heads/generated', 'refs/remotes/origin/generated']);
    const originBefore = git(remotePath, ['for-each-ref', '--format=%(refname) %(objectname)']);
    const nextBefore = git(repositoryPath, ['rev-parse', 'next']);

    const refusal = service.integrate(chainRequest(), collector);

    await expect(refusal).rejects.toBeInstanceOf(ConflictReviewMismatchException);
    await expect(refusal).rejects.toThrow(
      git(repositoryPath, ['rev-parse', 'integrated--merge-conflict']),
    );
    expect(git(remotePath, ['for-each-ref', '--format=%(refname) %(objectname)'])).toBe(
      originBefore,
    );
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextBefore);
  });

  it('uses a review base branch the remote moved after the read, when it is the same review (ON-44)', async () => {
    await build([apiFile('v1', 'v0')], 'build 1');
    mergeReviewOnForge([apiFile('v1 custom', 'v0')]);
    const human = join(scratchDirectory, 'human');
    const better = commitFiles(human, [apiFile('v1 custom, better', 'v0')], 'a better resolution');
    git(human, ['push', '--quiet', 'origin', 'integrated--merge-conflict']);
    resetCollector();

    await service.integrate(chainRequest(), collector);

    expect(listCodes()).toEqual([]);
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(better);
    expect(listRemoteBranches()).toEqual(['generated', 'main', 'next']);
    assertNoBlindForce();
  });

  it('resets generated only to its tip before this build when the invariant fails with commits queued', async () => {
    await build([apiFile('v1', 'v0')], 'build 1');
    await build([apiFile('v1', 'v2')], 'build 2');
    const third = await build([apiFile('v1', 'v3')], 'build 3');
    const nextBefore = git(repositoryPath, ['rev-parse', 'next']);
    mergeReviewOnForge([apiFile('v1 custom', 'v0')], [customFile[0]]);
    resetCollector();

    await build([apiFile('v1', 'v4')], 'build 4');

    expect(listCodes()).toEqual(['Repo/CustomCodeChanged']);
    expect(git(repositoryPath, ['rev-parse', 'generated'])).toBe(third);
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextBefore);
  });

  it('keeps a review open when commits were pushed onto its head after it merged, and deletes nothing', async () => {
    await build([apiFile('v1', 'v0')], 'build 1');
    mergeReviewOnForge([apiFile('v1 custom', 'v0')]);
    const human = join(scratchDirectory, 'human');
    git(human, ['checkout', '--quiet', 'generated--merge-conflict']);
    const newer = commitFiles(human, [['notes.md', 'newer\n']], 'pushed after the read');
    git(human, ['push', '--quiet', 'origin', 'generated--merge-conflict']);
    const nextBefore = git(repositoryPath, ['rev-parse', 'next']);
    resetCollector();

    await service.integrate(chainRequest(), collector);

    expect(listCodes()).toEqual(['Repo/IntegrationPaused']);
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(git(remotePath, ['rev-parse', 'generated--merge-conflict'])).toBe(newer);
    expect(listRemoteBranches()).toContain('integrated--merge-conflict');
    expect(runner.requests.filter(({ args }) => args.includes('--delete'))).toEqual([]);
  });

  it('pushes a review left local by an earlier run without --push when a paused run pushes', async () => {
    commitOn('generated', [apiFile('v1', 'v0')], 'build 1');
    await service.integrate(chainRequest({ isPushing: false }), collector);
    expect(listRemoteBranches()).toEqual(['generated', 'main', 'next']);
    const second = commitOn('generated', [apiFile('v1', 'v2')], 'build 2');

    await service.integrate(chainRequest({ committedGenerated: second }), collector);

    expect(listCodes()).toEqual(['Repo/ConflictPrOpened', 'Repo/IntegrationPaused']);
    expect(listRemoteBranches()).toEqual([
      'generated',
      'generated--merge-conflict',
      'integrated--merge-conflict',
      'main',
      'next',
    ]);
    expect(git(remotePath, ['rev-parse', 'integrated--merge-conflict'])).toBe(
      git(repositoryPath, ['rev-parse', 'integrated--merge-conflict']),
    );
    expect(git(remotePath, ['rev-parse', 'generated'])).toBe(second);
  });
});

/** The custom-code invariant, recording each request it checks. */
class RecordingInvariant extends CustomCodeInvariantService {
  readonly requests: ICustomCodeInvariantRequest[] = [];

  override check(
    request: ICustomCodeInvariantRequest,
    checkCollector: DiagnosticCollector,
  ): Promise<ICustomCodeInvariantOutcome> {
    this.requests.push(request);
    return super.check(request, checkCollector);
  }
}

describe('IntegrationChainService: the AST merge', () => {
  /** A generated class, then the same class with one method added at its end. */
  const client = (method: string): [string, string] => [
    'src/client.ts',
    `export class Client {\n  get(): string {\n    return 'v1';\n  }${method}\n}\n`,
  ];

  it('lands a pick it settles and passes the path to the invariant as resolved', async () => {
    const invariants: RecordingInvariant[] = [];
    const chain = createService((git) => {
      const invariant = new RecordingInvariant(git);
      invariants.push(invariant);
      return invariant;
    });
    await build([client('')], 'build 1');
    commitOn('next', [client('\n\n  custom(): void {}')], 'custom method');
    const conflicting = commitOn('generated', [client('\n\n  list(): void {}')], 'build 2');
    resetCollector();

    await chain.integrate(chainRequest({ committedGenerated: conflicting }), collector);

    expect(listCodes()).toEqual(['Repo/SemanticMergeApplied']);
    expect(git(repositoryPath, ['show', 'next:src/client.ts'])).toBe(
      client('\n\n  list(): void {}\n\n  custom(): void {}')[1].trim(),
    );
    expect(listIntegratedTrailers()).toContain(conflicting);
    expect(invariants[0]?.requests.map(({ resolvedPaths }) => resolvedPaths)).toEqual([
      ['src/client.ts'],
    ]);
  });
});
