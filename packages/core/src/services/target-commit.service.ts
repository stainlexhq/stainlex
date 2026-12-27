import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { OutputFileWriterService } from '@stainlex/writer-kit';

import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { IPreparedTarget } from '../interfaces/i-prepared-target.js';
import type { ITargetCheckResult } from '../interfaces/i-target-check-result.js';
import type { TargetCheckService } from './target-check.service.js';

/**
 * Checks one prepared target and commits its files, in the order its ownership needs: a target that
 * owns its whole output path is checked first, one with owned paths is committed first (M20 D222,
 * task 1542).
 */
export class TargetCommitService {
  /**
   * @param outputFileWriterService - commits or discards the staged files.
   * @param targetCheckService - runs the target's checks.
   */
  constructor(
    private readonly outputFileWriterService: OutputFileWriterService,
    private readonly targetCheckService: TargetCheckService,
  ) {}

  /**
   * Checks and commits one target.
   *
   * @param preparedTarget - the staged files and the request that checks them.
   * @param collector - receives the checks' findings.
   * @returns the checks' result. When it is `failed`, nothing was written, except for a target with
   *   owned paths, whose files stay (M20 D226).
   */
  checkAndCommit(
    preparedTarget: IPreparedTarget,
    collector: DiagnosticCollector,
  ): Promise<ITargetCheckResult> {
    return preparedTarget.prepared.ownedPaths === null
      ? this.checkThenCommit(preparedTarget, collector)
      : this.commitThenCheck(preparedTarget, collector);
  }

  /**
   * Checks a target in its staging directory and commits it unless a check failed, so a failing
   * target leaves its output path as it was.
   *
   * @returns the checks' result.
   */
  private async checkThenCommit(
    { prepared, checkRequest }: IPreparedTarget,
    collector: DiagnosticCollector,
  ): Promise<ITargetCheckResult> {
    const { outputFileWriterService, targetCheckService } = this;
    const checkResult = await targetCheckService
      .check(checkRequest, collector)
      .catch(async (error: unknown) => {
        // The check's own failure is what the user must see. A temporary directory that cannot be
        // deleted on top of it has a fresh random name, so no later run trips over it.
        await outputFileWriterService.discard(prepared).catch(() => undefined);
        throw error;
      });
    if (checkResult.outcome === TargetCheckOutcome.failed) {
      await outputFileWriterService.discard(prepared);
    } else {
      await outputFileWriterService.commit(prepared);
    }
    return checkResult;
  }

  /**
   * Commits a target with owned paths, then checks it in its output path, because its checks build
   * the user's whole site around the owned files (M20 D222, D226). The files stay when a check
   * fails.
   *
   * @returns the checks' result.
   */
  private async commitThenCheck(
    { prepared, checkRequest }: IPreparedTarget,
    collector: DiagnosticCollector,
  ): Promise<ITargetCheckResult> {
    await this.outputFileWriterService.commit(prepared);
    return this.targetCheckService.check(checkRequest, collector);
  }
}
