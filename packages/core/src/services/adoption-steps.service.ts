import { resolve } from 'node:path';

import { resolveRepositorySlug } from '@stainlex/config';
import {
  DomainException,
  FailOnThreshold,
  type IDiagnostic,
  type ISuppressionRule,
} from '@stainlex/diagnostics';
import {
  type IAdoptionDrift,
  type IAdoptionPush,
  type IAdoptionRecord,
  type IAdoptionReportRequest,
  workflowsDirectory,
} from '@stainlex/migrate';
import {
  type IHunkFingerprint,
  type IReviewRequestHost,
  releaseManagedPaths,
} from '@stainlex/repo';

import type { IAdoptOutcome } from '../interfaces/i-adopt-outcome.js';
import type { IAdoptionConclusion } from '../interfaces/i-adoption-conclusion.js';
import type { IAdoptionClosing } from '../interfaces/i-adoption-closing.js';
import type { IAdoptionStepsContext } from '../interfaces/i-adoption-steps-context.js';
import type { IAdoptionStepsParts } from '../interfaces/i-adoption-steps-parts.js';
import type { IVerifiedAdoption } from '../interfaces/i-verified-adoption.js';

/**
 * Runs `stainlex adopt` steps 4 to 9 (F46, M7 design §3.3, task 628-W) in the scratch clone, after
 * steps 0 to 3 wrote T1: the drift, G1 and N1, the invariant, the release state, the report and
 * `--push`.
 *
 * @remarks
 * - **Step 4** classifies D with the parity check, given the writer check of T1's target built from
 *   the SDK model T1 was written from, so a TypeScript drift's check 1 compiles (task 633).
 * - **Step 5** runs only with `--bot-identity`, which names G1's author, when the drift is not
 *   public and the run holds no unsuppressed Error or Fatal (P6): without the flag the run
 *   classifies and commits nothing (stainlex's own choice, UNCONFIRMED). Once step 6 held, or D
 *   waits for the conflict review, the adoption is recorded in the clone, so `--resume` and
 *   `--rollback` act on these commits.
 * - **The forge** is reached only with `--push`, which also reads the open release PRs step 7
 *   ages; without it the run is offline and no release PR is aged (stainlex's own choice,
 *   UNCONFIRMED). It is GitHub at the target's `production_repo`, else the local host.
 * - **Step 9** pushes only when the adoption was recorded, after step 7, so every finding can
 *   refuse it. Its deliberate failures are returned as
 *   `pushFailure`, after the report is built, so the report is printed first and the clone and
 *   record stay for `--resume --push`.
 * - Nothing outside the scratch clone is written, except what `--push` sends to the remote (P5);
 *   nothing is ever force-pushed.
 */
export class AdoptionStepsService {
  /**
   * @param parts - the migrate module, the diagnostics module, git, the forge factory, the writer
   *   check factory and the generator version.
   */
  constructor(private readonly parts: IAdoptionStepsParts) {}

  /**
   * Runs steps 4 to 6 after steps 0 to 3, then concludes the run.
   *
   * @param context - the clone, the layout, T1 and what it was built from.
   * @returns the outcome.
   * @throws GitCommandFailedException when git cannot read or write the scratch clone.
   */
  async runSteps(context: IAdoptionStepsContext): Promise<IAdoptOutcome> {
    const target = context.run.regeneration?.target ?? null;
    const drift = target === null ? null : await this.classifyDrift(context, target);
    const verified =
      target === null || drift === null
        ? null
        : await this.integrateAndVerify(context, target, drift);
    return this.conclude(this.toConclusion(context, drift, verified));
  }

  /**
   * Gathers steps 0 to 6 for the conclusion.
   *
   * @param context - the clone, the layout, the run and the flags.
   * @param drift - step 4, or `null`.
   * @param verified - steps 5 and 6, or `null`.
   * @returns the conclusion.
   */
  private toConclusion(
    context: IAdoptionStepsContext,
    drift: IAdoptionDrift | null,
    verified: IVerifiedAdoption | null,
  ): IAdoptionConclusion {
    return {
      workspace: context.workspace,
      layout: context.layout,
      run: context.run,
      collector: context.collector,
      suppressionRules: context.suppressionRules,
      drift,
      integration: verified === null ? null : verified.record.integration,
      invariant: verified === null ? null : verified.invariant,
      record: verified === null || verified.invariant?.isHeld === false ? null : verified.record,
      isPushing: context.request.isPushing,
    };
  }

  /**
   * Concludes a run that stopped at step 0: the layout step refused the repository.
   *
   * @param workspace - the scratch clone.
   * @param run - the layout step's result.
   * @param collector - the refusal's finding.
   * @returns the outcome, with no push.
   */
  concludeRefused(
    workspace: IAdoptionConclusion['workspace'],
    run: IAdoptionConclusion['run'],
    collector: IAdoptionConclusion['collector'],
  ): Promise<IAdoptOutcome> {
    return this.conclude({
      workspace,
      layout: null,
      run,
      collector,
      suppressionRules: [],
      drift: null,
      integration: null,
      invariant: null,
      record: null,
      isPushing: false,
    });
  }

  /**
   * Ends a run: `--push` (step 9), the release state (step 7) and the report.
   *
   * @param conclusion - the clone, the layout and steps 0 to 6.
   * @returns the outcome; a deliberate failure of the push is on `pushFailure`.
   * @throws GitCommandFailedException when git cannot read the scratch clone.
   */
  async conclude(conclusion: IAdoptionConclusion): Promise<IAdoptOutcome> {
    const { record, collector } = conclusion;
    const host =
      conclusion.isPushing && record !== null
        ? this.parts.createForgeHost(record.forgeRepository)
        : null;
    const closing = await this.close(conclusion, host);
    const { openReleasePullRequests, releaseState } = closing;
    const diagnostics = this.suppress(collector.list(), conclusion.suppressionRules);
    const { adoptionReportService } = this.parts.migrateModule;
    const report = adoptionReportService.build({
      run: conclusion.run,
      drift: conclusion.drift,
      driftHunks: await this.fingerprintDrift(conclusion),
      invariant: conclusion.invariant,
      releaseState,
      openReleasePullRequests,
      ...(await this.readWorkflowNamesAfter(conclusion)),
      diagnostics,
    });
    return {
      run: conclusion.run,
      diagnostics,
      isFailing: report.result.isFailing,
      report,
      markdown: adoptionReportService.renderMarkdown(report),
      integration: conclusion.integration,
      push: closing.push,
      rollback: null,
      pushFailure: closing.pushFailure,
    };
  }

  /**
   * Applies the reasoned suppressions.
   *
   * @param raised - every finding, in the order raised.
   * @param suppressionRules - the reasoned `Adoption/InputsUnpinned` rules.
   * @returns the findings left.
   */
  suppress(
    raised: readonly IDiagnostic[],
    suppressionRules: readonly ISuppressionRule[],
  ): readonly IDiagnostic[] {
    return this.parts.diagnosticsModule.diagnosticSuppressionService.apply(
      raised,
      suppressionRules,
      { reportsUnused: false, unreachedCodes: [] },
    ).diagnostics;
  }

  /**
   * Step 4: classifies D with the parity check and T1's writer check.
   *
   * @param context - the clone, the layout, the model and the sources.
   * @param target - T1's target.
   * @returns the drift.
   */
  private classifyDrift(context: IAdoptionStepsContext, target: string): Promise<IAdoptionDrift> {
    const { sources, model } = context;
    const [specPath = ''] = sources?.specOverrides ?? [];
    return this.parts.migrateModule.adoptionDriftService.classify({
      clonePath: context.workspace.clonePath,
      layout: context.layout,
      target,
      formatter: null,
      specPath: sources === null ? specPath : resolve(sources.startDirectory, specPath),
      idempotencyHeader: model?.client.idempotencyHeader ?? null,
      writerCheck: model === null ? null : this.parts.createWriterCheck(target, model),
      collector: context.collector,
    });
  }

  /**
   * Steps 5 and 6, when they may run: with `--bot-identity`, a drift that is not public, and no
   * unsuppressed Error or Fatal so far, which would refuse `--push` anyway (P6). The adoption is
   * recorded in the clone only once step 6 held, or D waits for the conflict review, so
   * `--resume` never acts on an adoption the run refused.
   *
   * @param context - the clone, the layout, the flags, the candidate and the suppressions.
   * @param target - T1's target.
   * @param drift - step 4's drift.
   * @returns the record and step 6's verdict, or `null` when step 5 may not run.
   */
  private async integrateAndVerify(
    context: IAdoptionStepsContext,
    target: string,
    drift: IAdoptionDrift,
  ): Promise<IVerifiedAdoption | null> {
    const isFailing = this.parts.diagnosticsModule.failOnPolicyService.isFailing(
      this.suppress(context.collector.list(), context.suppressionRules),
      FailOnThreshold.error,
    );
    if (drift.hasPublicDrift || context.request.botIdentity === null || isFailing) {
      return null;
    }
    const record = await this.integrate(context, target, drift);
    const invariant = await this.parts.migrateModule.adoptionInvariantService.verify({
      clonePath: context.workspace.clonePath,
      layout: context.layout,
      integration: record.integration,
      releaseManagedPaths: [],
      collector: context.collector,
    });
    if (invariant === null || invariant.isHeld) {
      await this.parts.migrateModule.adoptionWorkspaceService.recordAdoption(
        context.workspace,
        record,
      );
    }
    return { record, invariant };
  }

  /**
   * Step 5: commits G1 and integrates D.
   *
   * @param context - the clone, the layout, the flags and the candidate.
   * @param target - T1's target.
   * @param drift - step 4's drift, which is not public.
   * @returns the record to keep in the clone.
   */
  private async integrate(
    context: IAdoptionStepsContext,
    target: string,
    drift: IAdoptionDrift,
  ): Promise<IAdoptionRecord> {
    const { workspace, layout, run, request } = context;
    const forgeRepository = resolveRepositorySlug(context.productionRepositories[target]);
    const { adoptionIntegrationService } = this.parts.migrateModule.createAdoptionForgeSteps(
      this.parts.createForgeHost(forgeRepository),
    );
    const integration = await adoptionIntegrationService.integrate({
      clonePath: workspace.clonePath,
      layout,
      target,
      botIdentity: this.requireValue(request.botIdentity, 'botIdentity'),
      generatorVersion: this.parts.generatorVersion,
      candidate: this.requireValue(context.candidate, 'candidate'),
      inputPinning: this.requireValue(run.inputPinning, 'inputPinning'),
      drift,
      collector: context.collector,
    });
    return {
      target,
      integratedBranch: layout.integratedBranch,
      forgeRepository,
      integration,
      acceptedChanges: drift.acceptedChanges,
    };
  }

  /**
   * Steps 7 and 9: reads the open release PRs from the forge, then the release state, then pushes
   * G1 and N1, or the conflict branches and opens the one conflict review. The push comes last, so
   * every finding of the run, step 7's included, can refuse it.
   *
   * @param conclusion - the clone, the layout, the record and the run's findings.
   * @param host - the forge under `--push`, else `null`.
   * @returns the release PRs and state, what was pushed, or the deliberate failure that stopped it.
   */
  private async close(
    conclusion: IAdoptionConclusion,
    host: IReviewRequestHost | null,
  ): Promise<IAdoptionClosing> {
    const { layout, record, collector } = conclusion;
    const { adoptionReleaseStateService } = this.parts.migrateModule;
    const closing: IAdoptionClosing = {
      openReleasePullRequests: [],
      releaseState: null,
      push: null,
      pushFailure: null,
    };
    if (layout === null) {
      return closing;
    }
    try {
      closing.openReleasePullRequests =
        host === null
          ? []
          : await adoptionReleaseStateService.listOpenReleasePullRequests(host, layout);
      closing.releaseState = await adoptionReleaseStateService.read({
        repositoryPath: conclusion.workspace.clonePath,
        layout,
        openReleasePullRequests: closing.openReleasePullRequests,
        collector,
      });
      closing.push =
        host === null || record === null ? null : await this.push(conclusion, host, record);
    } catch (error) {
      if (!(error instanceof DomainException) || host === null) {
        throw error;
      }
      closing.pushFailure = error;
    }
    return closing;
  }

  /**
   * Step 9: pushes G1 and N1, or the conflict branches and then opens the one conflict review.
   *
   * @param conclusion - the clone, the layout and the run's findings.
   * @param host - the forge.
   * @param record - the target, the integrated branch, the forge repository and step 5's commits.
   * @returns what was pushed and the PR found or opened.
   */
  private async push(
    conclusion: IAdoptionConclusion,
    host: IReviewRequestHost,
    record: IAdoptionRecord,
  ): Promise<IAdoptionPush> {
    const { collector } = conclusion;
    const forgeSteps = this.parts.migrateModule.createAdoptionForgeSteps(host);
    const acceptedChanges = record.acceptedChanges ?? [];
    const push = await forgeSteps.adoptionPushService.push({
      workspace: conclusion.workspace,
      integratedBranch: record.integratedBranch,
      integration: record.integration,
      acceptedChanges,
      diagnostics: this.suppress(collector.list(), conclusion.suppressionRules),
      forgeRepository: record.forgeRepository,
    });
    await forgeSteps.adoptionIntegrationService.requestConflictReview(
      { layout: this.requireValue(conclusion.layout, 'layout'), target: record.target, collector },
      record.integration,
      acceptedChanges,
    );
    return push;
  }

  /**
   * Fingerprints D = diff(G0, G1), leaving out the release-managed paths, for the report's hunk
   * counts.
   *
   * @param conclusion - step 5's commits and the clone.
   * @returns the hunks; empty when step 5 did not commit G1.
   */
  private async fingerprintDrift(
    conclusion: IAdoptionConclusion,
  ): Promise<readonly IHunkFingerprint[]> {
    const { integration } = conclusion;
    if (integration === null) {
      return [];
    }
    return this.parts.gitRepositoryService.fingerprintHunks(
      conclusion.workspace.clonePath,
      integration.baseGenerated,
      integration.adoptedGenerated,
      releaseManagedPaths,
    );
  }

  /**
   * Reads the workflow file names of the adopted tree N1, which the report's H5 row compares with
   * N0's.
   *
   * @param conclusion - the layout, step 5's commits and the clone.
   * @returns the names under `workflowNamesAfter`, or nothing when there is no N1.
   */
  private async readWorkflowNamesAfter(
    conclusion: IAdoptionConclusion,
  ): Promise<Pick<IAdoptionReportRequest, 'workflowNamesAfter'>> {
    const adoptedIntegrated = conclusion.integration?.adoptedIntegrated ?? null;
    if (adoptedIntegrated === null || conclusion.layout === null) {
      return {};
    }
    const workflowNamesAfter = await this.parts.gitRepositoryService.history.listDirectoryEntries(
      conclusion.workspace.clonePath,
      adoptedIntegrated,
      workflowsDirectory,
    );
    return { workflowNamesAfter };
  }

  /**
   * Narrows a value every run that reached step 5 has.
   *
   * @param value - the value.
   * @param name - its name, for the error.
   * @returns the value.
   * @throws Error, a 500-class internal error, when it is missing: a wiring fault, never the user's.
   */
  private requireValue<T>(value: T | null, name: string): T {
    if (value === null) {
      throw new Error(`adopt reached step 5 without ${name}`);
    }
    return value;
  }
}
