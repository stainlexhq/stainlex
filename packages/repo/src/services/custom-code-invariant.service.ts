import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import {
  generatedConflictBranch,
  integratedConflictBranch,
} from '../constants/conflict-review.constant.js';
import { releaseManagedPaths } from '../constants/custom-code-invariant.constant.js';
import { productionRemote } from '../constants/generated-commit.constant.js';
import type { ICustomCodeComparison } from '../interfaces/i-custom-code-comparison.js';
import type { ICustomCodeInvariantOutcome } from '../interfaces/i-custom-code-invariant-outcome.js';
import type { ICustomCodeInvariantRequest } from '../interfaces/i-custom-code-invariant-request.js';
import type { ICustomCodeVerdict } from '../interfaces/i-custom-code-verdict.js';
import type { IHunkFingerprint } from '../interfaces/i-hunk-fingerprint.js';
import type { IHunkRange } from '../interfaces/i-hunk-range.js';
import type { GitRepositoryService } from './git-repository.service.js';

/**
 * Checks F37's promise, `generated..next == custom code`, after an integration (M6 design §3.2.6,
 * ON-40; M7's adopt reuses it).
 *
 * @remarks
 * A literal `git diff generated..next` fails once a release has edited the changelog, so the check
 * compares the custom-code patch before the integration, `diff(G_prev, I)`, with the one after it,
 * `diff(G_new, I')`: the same hunks, found by `git patch-id --stable`, which ignores line numbers
 * and whitespace. Paths the release process edits are left out. A custom hunk that is not carried
 * over is:
 * - absorbed, when `diff(G_prev, G_new)` holds a hunk with the same patch-id on that path (the
 *   generator now makes the same change): listed, and no Fatal;
 * - exempt, when its path was resolved by the AST merge or a human and it overlaps a hunk of
 *   `diff(G_prev, G_new)` there: listed;
 * - otherwise lost, and a Fatal.
 *
 * A hunk newly present after the integration on a path that was not resolved is also a change.
 * Stainlex-own, UNCONFIRMED against Stainless: the always-excluded list, the overlap rule (one line
 * of margin), the zero-context comparison, and three blind spots of patch-id: whitespace-only
 * differences, binary changes (compared by post-image blob), and a hunk moved within its file.
 */
export class CustomCodeInvariantService {
  /**
   * @param git - reads the diffs and resets the branches.
   */
  constructor(private readonly git: GitRepositoryService) {}

  /**
   * Compares the custom code before and after an integration.
   *
   * @param request - the branches, their tips before the integration, the extra release-managed
   *   paths and the resolved paths.
   * @param collector - receives `Repo/CustomCodeChanged` (Fatal) when custom code was lost, before
   *   the reset is tried, so it is raised even if the reset fails.
   * @returns whether it held, the paths that broke it, and the exempt and absorbed hunks. When it
   *   did not hold, both local branches are reset in one transaction (the integrated branch to
   *   `previousIntegrated`, the generated branch to `generatedResetTarget`), and nothing was pushed.
   * @throws RevisionNotFoundException when a branch or a previous commit is missing.
   * @throws GitCommandFailedException when git cannot run, or a branch to reset is checked out or
   *   moved meanwhile (then neither is reset).
   */
  async check(
    request: ICustomCodeInvariantRequest,
    collector: DiagnosticCollector,
  ): Promise<ICustomCodeInvariantOutcome> {
    const { repositoryPath, generatedBranch, integratedBranch } = request;
    const [generatedTip, newIntegrated] = await Promise.all([
      this.git.resolveRevision(repositoryPath, `refs/heads/${generatedBranch}`),
      this.git.resolveRevision(repositoryPath, `refs/heads/${integratedBranch}`),
    ]);
    const { violations, exemptHunks, absorbedHunks } = await this.acceptCustomOnlyHunks(
      request,
      await this.compare({ ...request, newIntegrated }),
    );
    const changedPaths = [...new Set(violations.map((hunk) => hunk.path))].sort((left, right) =>
      left < right ? -1 : 1,
    );
    if (changedPaths.length > 0) {
      this.raiseChanged(collector, request, changedPaths);
      await this.git.resetBranches(repositoryPath, [
        {
          branch: integratedBranch,
          expectedTip: newIntegrated,
          target: request.previousIntegrated,
        },
        {
          branch: generatedBranch,
          expectedTip: generatedTip,
          target: request.generatedResetTarget,
        },
      ]);
    }
    return { isHeld: changedPaths.length === 0, changedPaths, exemptHunks, absorbedHunks };
  }

  /**
   * Compares the custom code of two states of an integrated branch. It only reads.
   *
   * @param comparison - the two states, each with the generated commit it carries, and the
   *   resolved paths.
   * @returns what became of each custom hunk that differs; with no violation, the custom code held.
   * @throws GitCommandFailedException when git cannot run.
   */
  async compare(comparison: ICustomCodeComparison): Promise<ICustomCodeVerdict> {
    const { repositoryPath, previousGenerated, newGenerated } = comparison;
    const excluded = [...new Set([...releaseManagedPaths, ...comparison.releaseManagedPaths])];
    const diff = (from: string, to: string): Promise<readonly IHunkFingerprint[]> =>
      this.git.fingerprintHunks(repositoryPath, from, to, excluded);
    const [before, after, generated] = await Promise.all([
      diff(previousGenerated, comparison.previousIntegrated),
      diff(newGenerated, comparison.newIntegrated),
      diff(previousGenerated, newGenerated),
    ]);
    return this.classify(before, after, generated, new Set(comparison.resolvedPaths));
  }

  /**
   * Accepts, on the resume of a post-merge vetting review, every violating hunk in a file only
   * custom code has (the file is not in `G_new`'s tree) that the review listed (its flagged files,
   * in `resolvedPaths`; fix round 2): the human's fix of custom code that no
   * longer compiled is new custom code, not a loss (570-V; controller ruling of 2026-11-21, a
   * deliberate relaxation of ON-40 for that review alone).
   *
   * @param request - whether the resume is of such a review, and `G_new`.
   * @param verdict - the classified hunks.
   * @returns the verdict with those hunks moved from the violations to the exempt hunks, which
   *   lists them; unchanged for any other integration.
   */
  private async acceptCustomOnlyHunks(
    request: ICustomCodeInvariantRequest,
    verdict: ICustomCodeVerdict,
  ): Promise<ICustomCodeVerdict> {
    if (!request.isAcceptingCustomOnlyHunks || verdict.violations.length === 0) {
      return verdict;
    }
    const listed = new Set(request.resolvedPaths);
    const paths = [...new Set(verdict.violations.map((hunk) => hunk.path))].filter((path) =>
      listed.has(path),
    );
    const generatedFiles = await Promise.all(
      paths.map((path) =>
        this.git.history.readFileAt(request.repositoryPath, request.newGenerated, path),
      ),
    );
    const customOnly = new Set(paths.filter((_, index) => generatedFiles[index] === null));
    const accepted = verdict.violations.filter((hunk) => customOnly.has(hunk.path));
    return {
      violations: verdict.violations.filter((hunk) => !customOnly.has(hunk.path)),
      exemptHunks: [...verdict.exemptHunks, ...accepted],
      absorbedHunks: verdict.absorbedHunks,
    };
  }

  /**
   * Decides what to make of each hunk that differs before and after.
   *
   * @param before - the hunks of `diff(G_prev, I)`.
   * @param after - the hunks of `diff(G_new, I')`.
   * @param generated - the hunks of `diff(G_prev, G_new)`.
   * @param resolved - the paths the AST merge or a human resolved.
   * @returns the violations, the exempt hunks and the absorbed hunks.
   */
  private classify(
    before: readonly IHunkFingerprint[],
    after: readonly IHunkFingerprint[],
    generated: readonly IHunkFingerprint[],
    resolved: ReadonlySet<string>,
  ): ICustomCodeVerdict {
    const lost = this.subtract(before, after);
    const absorbedHunks = lost.filter((hunk) => this.isAbsorbed(hunk, generated));
    const remaining = lost.filter((hunk) => !absorbedHunks.includes(hunk));
    const exemptHunks = remaining.filter(
      (hunk) => resolved.has(hunk.path) && this.isNearGenerated(hunk, generated),
    );
    const violations = [
      ...remaining.filter((hunk) => !exemptHunks.includes(hunk)),
      ...this.subtract(after, before).filter((hunk) => !resolved.has(hunk.path)),
    ];
    return { violations, exemptHunks, absorbedHunks };
  }

  /**
   * Removes one hunk from `from` for each equal hunk (same path, same patch-id) in `remove`: a
   * counted comparison, so two identical hunks in one file are two hunks, never one. The config
   * branch copy check reuses it (task 569).
   *
   * @param from - the hunks to take from.
   * @param remove - the hunks to take away, each matching at most one.
   * @returns the hunks of `from` with no match, in order.
   */
  subtract(
    from: readonly IHunkFingerprint[],
    remove: readonly IHunkFingerprint[],
  ): readonly IHunkFingerprint[] {
    const counts = new Map<string, number>();
    for (const hunk of remove) {
      const key = `${hunk.path}\0${hunk.patchId}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return from.filter((hunk) => {
      const key = `${hunk.path}\0${hunk.patchId}`;
      const count = counts.get(key) ?? 0;
      counts.set(key, count - 1);
      return count <= 0;
    });
  }

  /**
   * Tells whether the generator makes the same change itself.
   *
   * @param hunk - a custom hunk that was not carried over.
   * @param generated - the hunks of `diff(G_prev, G_new)`.
   * @returns whether one of them has the same path and patch-id.
   */
  private isAbsorbed(hunk: IHunkFingerprint, generated: readonly IHunkFingerprint[]): boolean {
    return generated.some((other) => other.path === hunk.path && other.patchId === hunk.patchId);
  }

  /**
   * Tells whether a custom hunk overlaps a generator hunk on its path.
   *
   * @param hunk - a custom hunk.
   * @param generated - the hunks of `diff(G_prev, G_new)`.
   * @returns whether any generator hunk on the path touches its older-side lines, with one line of
   *   margin (git also conflicts on adjacent edits); a change with no hunk touches the whole file.
   */
  private isNearGenerated(hunk: IHunkFingerprint, generated: readonly IHunkFingerprint[]): boolean {
    return generated.some(
      (other) => other.path === hunk.path && this.overlaps(hunk.oldRange, other.oldRange),
    );
  }

  /**
   * Tells whether two older-side ranges overlap or touch.
   *
   * @param left - one range, or `null` for the whole file.
   * @param right - the other range, or `null` for the whole file.
   * @returns whether they share a line or are adjacent. A pure insertion after line `n` is the
   *   empty range from `n + 1` to `n`, so the margin matches git's conflict region: an insertion
   *   between lines 5 and 6 conflicts with an edit of line 5 or 6, not of line 4.
   */
  private overlaps(left: IHunkRange | null, right: IHunkRange | null): boolean {
    if (left === null || right === null) {
      return true;
    }
    const leftFirst = left.lines === 0 ? left.start + 1 : left.start;
    const rightFirst = right.lines === 0 ? right.start + 1 : right.start;
    const leftLast = left.start + left.lines - (left.lines === 0 ? 0 : 1);
    const rightLast = right.start + right.lines - (right.lines === 0 ? 0 : 1);
    return leftFirst <= rightLast + 1 && rightFirst <= leftLast + 1;
  }

  /**
   * Raises the Fatal that custom code was lost, naming the paths.
   *
   * @param collector - receives the diagnostic.
   * @param request - names the branches that are reset, and whether a conflict review is being
   *   resumed: the message and the fix then say that a review resolves conflicts only, and how
   *   to go on (ON-51).
   * @param changedPaths - the paths where custom code was lost or changed.
   */
  private raiseChanged(
    collector: DiagnosticCollector,
    request: ICustomCodeInvariantRequest,
    changedPaths: readonly string[],
  ): void {
    const { generatedBranch, integratedBranch, isClosingReview } = request;
    const reviewRule = isClosingReview
      ? ` A conflict review resolves conflicts only: move any other change onto '${integratedBranch}'.`
      : '';
    collector.add({
      code: 'Repo/CustomCodeChanged',
      severity: DiagnosticSeverity.fatal,
      message:
        `The integration changed custom code in ${changedPaths.join(', ')}; the local ` +
        `'${generatedBranch}' and '${integratedBranch}' branches are reset to ` +
        `their previous commits and nothing is pushed.${reviewRule}`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: isClosingReview
        ? `Take the change to those paths out of '${integratedConflictBranch}' and commit it on ` +
          `'${integratedBranch}' instead. Or, if the resolution is right as it stands, delete ` +
          `'${integratedConflictBranch}' and '${generatedConflictBranch}' (in this clone and on ` +
          `'${productionRemote}'), run 'git fetch --prune ${productionRemote}', and build again: ` +
          'that accepts the resolution without this check.'
        : null,
    });
  }
}
