import { basename } from 'node:path';

import { resolveRepositorySlug } from '@stainlex/config';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  FailOnThreshold,
  type IDiagnostic,
  type ISuppressionRule,
} from '@stainlex/diagnostics';
import {
  type IAdoptionInputPinning,
  type IAdoptionInputPinningRequest,
  type IAdoptionRegeneration,
  type IAdoptionTreeRequest,
  type IAdoptionWorkspace,
  inputsUnpinnedCode,
} from '@stainlex/migrate';
import type { ISdkModel } from '@stainlex/sdk-model';

import {
  noRegeneratedTreeCode,
  noRegeneratedTreeFix,
} from '../constants/adoption-regeneration.constant.js';
import type { IAdoptOutcome } from '../interfaces/i-adopt-outcome.js';
import type { IAdoptRequest } from '../interfaces/i-adopt-request.js';
import type { IAdoptionInputs } from '../interfaces/i-adoption-inputs.js';
import type { IAdoptionParts } from '../interfaces/i-adoption-parts.js';
import type { IBuildSourceRequest } from '../interfaces/i-build-source-request.js';

/**
 * Runs `stainlex adopt` steps 0 to 3 (F46, M7 design �3.3) in a scratch clone: the layout, the
 * preconditions, the workflow scan, the input-pinning ladder and T1, built through core's own
 * build. Steps 4 to 9 are `AdoptionStepsService`'s.
 */
export class AdoptionService {
  /**
   * @param parts - the candidate's measurement, the build, the migrate module, the collector
   *   factory and steps 4 to 9.
   */
  constructor(private readonly parts: IAdoptionParts) {}

  /**
   * Adopts a Stainless repository (F46 `stainlex adopt`, M7 design �3.3): makes
   * the scratch clone, detects the layout there (step 0), refusing a repository that another
   * generator took over or that has no `generated` or integrated branch, checks the preconditions
   * (step 1), scans the custom workflows for hosted Stainless names (step 8, which needs only G0
   * and N0, so it runs before the build and never blocks it) and runs the input-pinning ladder,
   * then regenerates T1 in the clone (step 3) only when the inputs are pinned, or
   * `Adoption/InputsUnpinned` is suppressed by a reasoned rule (coordinator ruling, task 620): T1
   * is never built from unverified inputs, so a date-paired or count-only run without that
   * confirmation, or one with a mismatch, stops before the build.
   *
   * @param request - the repository, where stainlex was run, the freeze time and the ladder's flags.
   * @returns the run, its report, its findings, whether it failed, and what `--push` did.
   * @throws AdoptionWorkspaceUnavailableException when the scratch clone exists or would lie inside
   *   the working tree of the repository or of the config repository.
   * @throws GitCommandFailedException when the path is not a readable git repository.
   * @throws DomainException for a deliberate failure of the candidate's sources, such as a missing spec.
   * @remarks
   * - The user's repository is read only by the clone's fetch and by precondition 4's clean-tree
   *   check; every other read and every write happens in the clone.
   * - The clone is kept only when T1 was written into it: it is the run's output, with the
   *   adoption record once step 5 committed G1 (`--resume`, `--rollback`). A run that
   *   stops earlier, or throws before the adoption is recorded, deletes it, so a rerun is never
   *   refused for a clone holding nothing.
   * - Precondition 4's refusal (a dirty tree, an integrated branch behind or diverged from the
   *   mirror) is returned on `run.preconditions.refusal`, not thrown, so the caller reports every
   *   finding first and then throws it (exit 2). Nothing is regenerated then.
   * - The one suppression applied is a reasoned `diagnostics.ignored` entry for
   *   `Adoption/InputsUnpinned` in the candidate config (repo adoption §3, P6); it hides the finding
   *   and never marks the inputs pinned.
   */
  async adopt(request: IAdoptRequest): Promise<IAdoptOutcome> {
    const { adoptionWorkspaceService } = this.parts.migrateModule;
    const workspace = await adoptionWorkspaceService.createScratchClone({
      sourcePath: request.repositoryPath,
      startDirectory: request.startDirectory,
      configRepositoryPath: request.configRepositoryPath,
    });
    try {
      const outcome = await this.adoptInClone(request, workspace);
      if ((outcome.run.regeneration?.clonePath ?? null) === null) {
        await adoptionWorkspaceService.rollback(workspace);
      }
      return outcome;
    } catch (error) {
      // A recorded adoption may already be on the remote: its clone and record are what
      // `--resume` and `--rollback` act on, so they are kept (task 626 note, item 5).
      const isRecorded = await adoptionWorkspaceService
        .reopenScratchClone(request.repositoryPath, request.startDirectory)
        .then(
          () => true,
          () => false,
        );
      // The run's own failure is what the user must see; a clone a failed delete leaves behind is
      // named, with the delete hint, by the next run's refusal.
      if (!isRecorded) {
        await adoptionWorkspaceService.rollback(workspace).catch(() => undefined);
      }
      throw error;
    }
  }

  /**
   * Runs steps 0 to 3 in the scratch clone, then hands the run to steps 4 to 9.
   *
   * @param request - the repository as given and the flags.
   * @param workspace - the scratch clone.
   * @returns the outcome.
   */
  private async adoptInClone(
    request: IAdoptRequest,
    workspace: IAdoptionWorkspace,
  ): Promise<IAdoptOutcome> {
    const { diagnosticsModule, migrateModule } = this.parts;
    const collector = diagnosticsModule.createCollector();
    const repositoryPath = workspace.clonePath;
    const layoutRun = await migrateModule.adoptionLayoutService.detect({
      repositoryPath,
      collector,
    });
    const { layout } = layoutRun;
    if (layout === null) {
      return this.parts.adoptionStepsService.concludeRefused(workspace, layoutRun, collector);
    }
    const preconditions = await migrateModule.adoptionPreconditionService.checkPreconditions({
      repositoryPath,
      sourcePath: request.repositoryPath,
      layout,
      frozenAt: request.frozenAt,
      collector,
    });
    // After the preconditions, never beside them: a failure then rolls back no clone a git still reads.
    await migrateModule.adoptionWorkflowScanService.scan({ repositoryPath, layout, collector });
    const pinningRequest: IAdoptionInputPinningRequest = {
      repositoryPath,
      layout,
      candidate: null,
      configRevision: workspace.configRevision,
      collector,
    };
    const inputs = await this.measureInputs(request, workspace, pinningRequest);
    const inputPinning = await migrateModule.adoptionInputPinningService.pin({
      ...pinningRequest,
      candidate: inputs.candidate,
    });
    const isRegenerable =
      preconditions.refusal === null &&
      inputs.candidate !== null &&
      this.areInputsConfirmed(inputPinning, collector.list(), inputs.suppressionRules);
    const [regeneration, model] =
      isRegenerable && inputs.sources !== null
        ? await this.regenerate(
            { workspace, layout, collector },
            inputs.sources,
            inputs.productionRepositories,
          )
        : [null, null];
    return this.parts.adoptionStepsService.runSteps({
      request,
      workspace,
      layout,
      run: { layout, preconditions, inputPinning, regeneration },
      collector,
      candidate: inputs.candidate,
      sources: inputs.sources,
      model,
      suppressionRules: inputs.suppressionRules,
      productionRepositories: inputs.productionRepositories,
    });
  }

  /**
   * Measures the candidate: `--spec` and `--config` when given, else rung 4's one config-repo
   * commit, read in the scratch clone (task 620, hand-off 1).
   *
   * @param request - the flags.
   * @param workspace - the scratch clone.
   * @param pinningRequest - the ladder's request, with no candidate yet.
   * @returns what was measured; no candidate when neither source applies or loads.
   */
  private async measureInputs(
    request: IAdoptRequest,
    workspace: IAdoptionWorkspace,
    pinningRequest: IAdoptionInputPinningRequest,
  ): Promise<IAdoptionInputs> {
    const { adoptionInputService, migrateModule } = this.parts;
    const pairedCommit =
      request.candidateSources === null
        ? await migrateModule.adoptionDatePairingService.findPairedCommit(pinningRequest)
        : null;
    return pairedCommit === null
      ? adoptionInputService.measureCandidate(request)
      : adoptionInputService.measureConfigCommit(
          workspace,
          pairedCommit,
          request.transformedSpecPath,
        );
  }

  /**
   * Step 3: builds every target at the candidate's sources into the scratch clone's `.git`, then
   * writes the one that is this repository's as T1 (M7 design §3.3).
   *
   * @param treeRequest - the clone, its layout and the collector.
   * @param sources - where the candidate was read from.
   * @param productionRepositories - each target's `production_repo`, by target name.
   * @returns the regeneration, with no target when none was written or none is this repository's,
   *   and the SDK model the targets were written from (`null` when none was built).
   * @throws DomainException the build raised deliberately; the caller deletes the clone.
   * @remarks
   * The build runs with `--fail-on never` and no test step, as `diff`'s side builds do: its own
   * findings are `build`'s and `lint`'s to report.
   */
  private async regenerate(
    treeRequest: Omit<IAdoptionTreeRequest, 'target'>,
    sources: IBuildSourceRequest,
    productionRepositories: Readonly<Record<string, string>>,
  ): Promise<[IAdoptionRegeneration, ISdkModel | null]> {
    const { workspace } = treeRequest;
    const { outcome, model } = await this.parts.buildService.buildWithModel({
      ...sources,
      failOn: FailOnThreshold.never,
      isTestStepSkipped: true,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
      scratchOutputRoot: workspace.outputRoot,
    });
    if (outcome.error !== null) {
      throw outcome.error;
    }
    const written = outcome.writtenTargets.map(({ target }) => target).sort();
    const repositoryName = basename(workspace.clonePath);
    const target = this.selectTarget(written, productionRepositories, repositoryName);
    if (target === null) {
      const noTarget: IAdoptionRegeneration = {
        target: null,
        clonePath: null,
        manifestVersion: null,
        detail: `no T1: the build wrote ${written.length === 0 ? 'no target' : written.join(', ')}, and the rule (the one target whose production_repo names ${repositoryName}, else the only target written) picks none of them; run stainlex build for the build's findings`,
      };
      this.raiseNoRegeneratedTree(treeRequest.collector, noTarget.detail);
      return [noTarget, model];
    }
    const regeneration =
      await this.parts.migrateModule.adoptionWorkspaceService.writeRegeneratedTree({
        ...treeRequest,
        target,
      });
    return [regeneration, model];
  }

  /**
   * Raises `Adoption/NoRegeneratedTree` (Error): the inputs were confirmed but step 3 wrote no T1, so
   * nothing can be adopted and the run must not exit 0 (task 641 fix round 1, ruling G1).
   *
   * @param collector - the run's collector.
   * @param detail - the regeneration's `no T1` detail, which the message repeats.
   */
  private raiseNoRegeneratedTree(collector: DiagnosticCollector, detail: string): void {
    collector.add({
      code: noRegeneratedTreeCode,
      severity: DiagnosticSeverity.error,
      message: `Adoption wrote no regenerated tree (T1), so nothing was adopted: ${detail.replace(/^no T1: /u, '')}.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: noRegeneratedTreeFix,
    });
  }

  /**
   * Picks the written target that is T1. Stainlex's own rule, UNCONFIRMED: when any target's
   * `production_repo` names the repository, the one such target, provided it was written; when
   * none does, the only target written.
   *
   * @param written - the targets the build wrote, sorted.
   * @param productionRepositories - each target's `production_repo`, by target name.
   * @param repositoryName - the repository's name: the scratch clone's directory.
   * @returns the target, or `null` when the rule picks none.
   */
  private selectTarget(
    written: readonly string[],
    productionRepositories: Readonly<Record<string, string>>,
    repositoryName: string,
  ): string | null {
    const named = Object.keys(productionRepositories).filter((target) =>
      this.namesRepository(productionRepositories[target], repositoryName),
    );
    const [candidate = null] = named.length === 0 ? written : named;
    const isOnlyChoice = named.length === 0 ? written.length === 1 : named.length === 1;
    return isOnlyChoice && candidate !== null && written.includes(candidate) ? candidate : null;
  }

  /**
   * Tells whether a `production_repo` names a repository.
   *
   * @param productionRepo - `org/repo[#branch]`, or `undefined` when the target sets none.
   * @param repositoryName - the repository's directory name.
   * @returns whether its `repo` part is the name, ignoring case.
   */
  private namesRepository(productionRepo: string | undefined, repositoryName: string): boolean {
    const slug = resolveRepositorySlug(productionRepo);
    return slug?.split('/').at(-1)?.toLowerCase() === repositoryName.toLowerCase();
  }

  /**
   * Tells whether the inputs are confirmed enough to build T1 from: pinned by the ladder, or
   * unpinned with `Adoption/InputsUnpinned` raised and then suppressed by a reasoned rule. A
   * mismatch raises no `Adoption/InputsUnpinned`, so it is never confirmed.
   *
   * @param inputPinning - the ladder's result.
   * @param raised - every finding so far.
   * @param suppressionRules - the candidate config's reasoned `Adoption/InputsUnpinned` rules.
   * @returns whether T1 may be built.
   */
  private areInputsConfirmed(
    inputPinning: IAdoptionInputPinning,
    raised: readonly IDiagnostic[],
    suppressionRules: readonly ISuppressionRule[],
  ): boolean {
    if (inputPinning.isPinned) {
      return true;
    }
    const isUnpinned = ({ code }: IDiagnostic): boolean => code === inputsUnpinnedCode;
    return (
      raised.some(isUnpinned) &&
      !this.parts.adoptionStepsService.suppress(raised, suppressionRules).some(isUnpinned)
    );
  }
}
