import type { IJsonObject } from '@stainlex/config';
import type {
  IDiagnostic,
  IDiagnosticsModule,
  PipelineStoppedException,
} from '@stainlex/diagnostics';

import { noTargetsOutcome } from '../constants/no-targets-outcome.constant.js';
import { targetCheckCodes } from '../constants/target-check-codes.constant.js';
import { BuildStage } from '../enums/build-stage.enum.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IBuildRun } from '../interfaces/i-build-run.js';
import type { ISpecOutcome } from '../interfaces/i-spec-outcome.js';
import type { ITargetsOutcome } from '../interfaces/i-targets-outcome.js';
import type { IWrittenTarget } from '../interfaces/i-written-target.js';
import type { WorkspaceRelativePathService } from './workspace-relative-path.service.js';

/**
 * Turns a run's state into the outcome a front end prints: the final diagnostics, whether the run
 * failed, and every reported path relative to the workspace root.
 *
 * @remarks
 * - `diagnostics.ignored` is applied once, over the final list of every outcome, before `--fail-on`
 *   reads it (F4). A stale rule is reported only by a run that completed: a config that did not
 *   validate gave no rules, and a Fatal, an error or a stop before the SDK model means the checks a
 *   rule is about did not all run. `lint` never ran the target checks, so it leaves their rules be.
 * - Then every path in the diagnostics, the written targets and a deliberate failure's message is
 *   made relative to the workspace root (ruling T2a), through `WorkspaceRelativePathService`.
 */
export class BuildOutcomeService {
  /**
   * @param diagnosticsModule - the suppression service and the `--fail-on` policy.
   * @param workspaceRelativePathService - makes the reported paths relative to the root.
   */
  constructor(
    private readonly diagnosticsModule: IDiagnosticsModule,
    private readonly workspaceRelativePathService: WorkspaceRelativePathService,
  ) {}

  /**
   * The outcome of a run that was not stopped by a Fatal: failing at the threshold, on a failed
   * step, or on a deliberate failure.
   *
   * @param request - the run's request, for `--fail-on`.
   * @param run - the run's state.
   * @param targetsOutcome - what the write-targets stage did. Its `error`'s message is rewritten in
   *   place so its paths are relative.
   * @param isRunComplete - whether every stage up to the run's last one ran.
   * @returns the outcome.
   */
  toOutcome(
    request: IBuildRequest,
    run: IBuildRun,
    targetsOutcome: ITargetsOutcome,
    isRunComplete: boolean,
  ): IBuildOutcome {
    const reportsUnused = isRunComplete && targetsOutcome.error === null;
    const diagnostics = this.finaliseDiagnostics(run, reportsUnused);
    const isFailing =
      this.diagnosticsModule.failOnPolicyService.isFailing(diagnostics, request.failOn) ||
      targetsOutcome.failedTargets.length > 0 ||
      targetsOutcome.error !== null;
    if (targetsOutcome.error !== null) {
      this.workspaceRelativePathService.applyRelativePaths(targetsOutcome.error, run.pathScope);
    }
    const toRelative = (targets: readonly IWrittenTarget[]): IWrittenTarget[] =>
      this.workspaceRelativePathService.toRelativeWrittenTargets(targets, run.pathScope);
    const { writtenTargets, writtenFailedTargets } = targetsOutcome;
    return {
      diagnostics,
      ...targetsOutcome,
      writtenTargets: toRelative(writtenTargets),
      ...(writtenFailedTargets === undefined
        ? {}
        : { writtenFailedTargets: toRelative(writtenFailedTargets) }),
      isFailing,
      skippedMembers: run.skippedMembers,
    };
  }

  /**
   * The outcome of a run a Fatal stopped: always failing, with nothing written.
   *
   * @param stop - the stop, carrying the Fatal.
   * @param run - the run's state.
   * @returns the outcome.
   * @remarks
   * Some stages record the Fatal in the collector before throwing and some (discovery) do not, so it
   * is added only when it is not already there. The Fatal is a diagnostic, not an `error`: the
   * exit code is `1`, the same as any failing run.
   */
  toStoppedOutcome(stop: PipelineStoppedException, run: IBuildRun): IBuildOutcome {
    if (!run.collector.list().includes(stop.diagnostic)) {
      run.collector.add(stop.diagnostic);
    }
    return {
      diagnostics: this.finaliseDiagnostics(run, false),
      ...noTargetsOutcome,
      isFailing: true,
    };
  }

  /**
   * The outcome of a `spec --transformed` run that got as far as loading the spec.
   *
   * @param request - the run's request, for `--fail-on`.
   * @param run - the run's state.
   * @param document - the transformed document, or `null` when it cannot be produced.
   * @returns the outcome. No ignore rule is reported as stale, as the SDK model never ran, and a
   *   run with no document fails whatever `--fail-on` says (ruling G45).
   */
  toSpecOutcome(
    request: IBuildRequest,
    run: IBuildRun,
    document: IJsonObject | null,
  ): ISpecOutcome {
    const diagnostics = this.finaliseDiagnostics(run, false);
    const isFailing =
      document === null ||
      this.diagnosticsModule.failOnPolicyService.isFailing(diagnostics, request.failOn);
    return { diagnostics, document, isFailing };
  }

  /**
   * Applies the `diagnostics.ignored` rules to the run's final list (F4), then makes its paths
   * relative to the workspace root (ruling T2a). A Fatal is never removed.
   *
   * @param reportsUnused - whether a rule that matched nothing is reported as stale.
   */
  finaliseDiagnostics(run: IBuildRun, reportsUnused: boolean): IDiagnostic[] {
    const { diagnostics } = this.diagnosticsModule.diagnosticSuppressionService.apply(
      run.collector.list(),
      run.suppressionRules,
      {
        reportsUnused,
        unreachedCodes: run.lastStage === BuildStage.buildSdkModel ? targetCheckCodes : [],
      },
    );
    return this.workspaceRelativePathService.toRelativeDiagnostics(diagnostics, run.pathScope);
  }
}
