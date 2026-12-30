import { DomainException, PipelineStoppedException } from '@stainlex/diagnostics';
import type { ISdkModel, ISdkModelSource } from '@stainlex/sdk-model';

import { noTargetsOutcome } from '../constants/no-targets-outcome.constant.js';
import { BuildStage } from '../enums/build-stage.enum.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import type { IBuildRun } from '../interfaces/i-build-run.js';
import type { IBuildParts } from '../interfaces/i-build-parts.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IBuildSourceRequest } from '../interfaces/i-build-source-request.js';
import type { IBuildWithRunState } from '../interfaces/i-build-with-run-state.js';
import type { IInspectedModel } from '../interfaces/i-inspected-model.js';
import type { IInspectedSources } from '../interfaces/i-inspected-sources.js';
import type { ILintWithInputs } from '../interfaces/i-lint-with-inputs.js';
import type { IMigrateRequest } from '../interfaces/i-migrate-request.js';
import type { ISpecOutcome } from '../interfaces/i-spec-outcome.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';

/**
 * Runs the pipeline stage by stage, in the order of {@link BuildStage} (phase 1 plan, M0 task 11).
 *
 * @remarks
 * - Every stage reports all of its findings and the run carries on (F4), with two stops before the
 *   SDK model is built and before anything is written:
 *   - a config that fails validation, or a spec that is not valid OpenAPI (rulings R12, R28). The
 *     run ends with the findings so far. For `lint`, `--fail-on` decides the exit; for `build`,
 *     which then writes nothing, the run fails whatever `--fail-on` says (ruling G45);
 *   - a Fatal. The stage that finds it throws `PipelineStoppedException`; this service turns that
 *     into a failing outcome holding every finding, the Fatal included, so none is lost.
 * - `build --integrate` builds each target in a scratch directory and commits it onto its clone's
 *   `generated` branch through `IntegrationService`, instead of replacing the output path (F37).
 * - A workspace pinned to another `generator_version` is the same kind of stop: an Error, then the
 *   remaining stages report their findings, and nothing is built (F3).
 * - Diagnostics below the Fatal do not stop the build: with `--fail-on warning` a build with one
 *   Warning still writes its output and then fails (F4 acceptance 3).
 * - Any other deliberate failure (a `DomainException`, such as a missing spec or output path) also
 *   ends the run as an outcome, carrying the exception beside every finding collected so far, so
 *   the front end reports both and exits with the exception's own code.
 * - Anything else is an internal fault and passes through unchanged (exit `3`).
 * - `diagnostics.ignored` is applied once, over the final list of every outcome, before `--fail-on`
 *   reads it (F4). A stale rule is reported only by a run that completed: a config that did not
 *   validate gave no rules, and a Fatal, an error or a stop before the SDK model means the checks a
 *   rule is about did not all run. `lint` never ran the target checks, so it leaves their rules be.
 * - Every path in the final diagnostics, the written targets and a deliberate failure's message is
 *   made relative to the workspace root (ruling T2a), once, after suppression; before discovery
 *   returns, the root is the start directory.
 */
export class BuildService {
  /**
   * @param parts - the modules and services each stage runs.
   */
  constructor(private readonly parts: IBuildParts) {}

  /**
   * Runs every stage and writes each enabled, shipped target.
   *
   * @param request - the run's inputs and threshold.
   * @returns the findings, the targets written and whether the run failed.
   */
  build(request: IBuildRequest): Promise<IBuildOutcome> {
    return this.run(request, this.createRun(request, BuildStage.writeTargets));
  }

  /**
   * Runs the stages up to and including the SDK model, and writes nothing (F42 `lint`).
   *
   * @param request - the run's inputs and threshold.
   * @returns the findings and whether the run failed.
   */
  lint(request: IBuildRequest): Promise<IBuildOutcome> {
    return this.run(request, this.createRun(request, BuildStage.buildSdkModel));
  }

  /**
   * Runs `lint` and also returns the local files it read, for `lint --watch` to watch next.
   *
   * @param request - the run's inputs and threshold.
   * @returns the outcome, the files read, sorted, and whether that is every input.
   */
  async lintCollectingInputs(request: IBuildRequest): Promise<ILintWithInputs> {
    const run = this.createRun(request, BuildStage.buildSdkModel);
    const outcome = await this.run(request, run);
    return this.parts.buildInputService.toLintWithInputs(outcome, run);
  }

  /**
   * Runs `build` and also returns the local files it read, for `stainlex docs` to watch next.
   *
   * @param request - the run's inputs and threshold.
   * @returns the outcome, the files read, sorted, and whether that is every input.
   */
  async buildCollectingInputs(request: IBuildRequest): Promise<ILintWithInputs> {
    const run = this.createRun(request, BuildStage.writeTargets);
    const outcome = await this.run(request, run);
    return this.parts.buildInputService.toLintWithInputs(outcome, run);
  }

  /**
   * Runs `build` and also returns the SDK model it wrote from, for the conformance run, which
   * writes each fixture's driver from it (F20).
   *
   * @param request - the run's inputs and threshold.
   * @returns the outcome, the model the write-targets stage was given, or `null` when the run
   *   stopped before that stage, and the ignore rules and path scope the run ended with.
   */
  buildWithModel(request: IBuildRequest): Promise<IBuildWithRunState> {
    return this.runWithState(request, BuildStage.writeTargets);
  }

  /**
   * Runs `lint` and also returns what the run ended with, as `buildWithModel` does: the config's
   * targets and the ignore rules, which `release status` needs to detect breaks (F38, 577-B).
   *
   * @param request - the run's inputs and threshold.
   * @returns the outcome, the model, the ignore rules, the path scope and the config's targets.
   */
  lintWithRunState(request: IBuildRequest): Promise<IBuildWithRunState> {
    return this.runWithState(request, BuildStage.buildSdkModel);
  }

  /**
   * Runs the stages up to `lastStage` and returns the outcome with the state the run ended with.
   *
   * @param request - the run's inputs and threshold.
   * @param lastStage - the last stage to run.
   * @returns the outcome, the model, the ignore rules, the path scope and the config's targets.
   */
  private async runWithState(
    request: IBuildRequest,
    lastStage: BuildStage,
  ): Promise<IBuildWithRunState> {
    const run = this.createRun(request, lastStage);
    const outcome = await this.run(request, run);
    return {
      outcome,
      model: run.model,
      suppressionRules: run.suppressionRules,
      pathScope: run.pathScope,
      targets: run.loaded?.config?.targets ?? {},
      githubOrg: run.loaded?.config?.organization.github_org,
    };
  }

  /**
   * Runs the stages up to and including the SDK model, as `lint` does, and returns what they loaded
   * and built: the raw inputs, the model and the ignore rules (F46 `adopt`, which measures a
   * candidate spec and config without writing anything).
   *
   * @param request - the run's inputs.
   * @returns what was loaded, the model (`null` when the run stopped before it), the rules, the findings, the config's
   *   enabled targets and, as `error`, the deliberate failure that ended the run (such as a missing spec), which is
   *   returned, not thrown; else `null`.
   */
  async inspectModel(request: IBuildRequest): Promise<IInspectedModel> {
    const run = this.createRun(request, BuildStage.buildSdkModel);
    const { diagnostics, error } = await this.run(request, run);
    const config = run.loaded?.config ?? null;
    return {
      loaded: run.loaded,
      model: run.model,
      suppressionRules: run.suppressionRules,
      diagnostics,
      error,
      enabledTargets:
        config === null ? [] : this.parts.buildSourceService.listEnabledTargets(config),
    };
  }

  /**
   * Runs the stages up to and including loading the spec, and returns the spec after
   * `openapi.transforms` (F42 `spec --transformed`).
   *
   * @param request - the run's inputs and threshold.
   * @returns the transformed document, or `null` when it cannot be produced, with the findings.
   * @throws DomainException for a deliberate failure, such as a missing spec.
   * @remarks
   * - No ignore rule is reported as stale: the SDK model and the target checks never run, so the
   *   findings a rule is about were not all looked for.
   * - A run with no document fails whatever `--fail-on` says, as a build that writes nothing does
   *   (ruling G45).
   */
  async transformSpec(request: IBuildRequest): Promise<ISpecOutcome> {
    const run = this.createRun(request, BuildStage.loadSpec);
    try {
      const sources = await this.parts.buildSourceService.loadSources(request, run);
      const document = sources?.modelSource.spec.bundledDocument ?? null;
      return this.parts.buildOutcomeService.toSpecOutcome(request, run, document);
    } catch (error) {
      const { diagnostics, isFailing } = this.resolveSourceStop(error, run);
      return { diagnostics, document: null, isFailing };
    }
  }

  /**
   * Runs the stages up to and including loading the spec and returns what they loaded and found,
   * for a command that reads the inputs without building (F46 `migrate`).
   *
   * @param request - the run's inputs.
   * @returns what was loaded before the run ended, which is `null` only when it stopped before the
   *   config was read, and the findings.
   * @throws DomainException for a deliberate failure, such as a missing spec.
   * @remarks
   * As for `transformSpec`, no ignore rule is reported as stale, since the checks a rule is about
   * did not all run.
   */
  async inspectSources(request: IMigrateRequest): Promise<IInspectedSources> {
    const run = this.createRun(request, BuildStage.loadSpec);
    try {
      await this.parts.buildSourceService.loadSources(request, run);
      const diagnostics = this.parts.buildOutcomeService.finaliseDiagnostics(run, false);
      return { loaded: run.loaded, diagnostics };
    } catch (error) {
      const { diagnostics } = this.resolveSourceStop(error, run);
      return { loaded: run.loaded, diagnostics };
    }
  }

  /**
   * Turns a stop of the source stages into an outcome: a Fatal ends the run with every finding; a
   * deliberate failure has its paths made relative and is rethrown for the front end to report.
   *
   * @throws DomainException for a deliberate failure, and anything else unchanged.
   */
  private resolveSourceStop(error: unknown, run: IBuildRun): IBuildOutcome {
    if (error instanceof PipelineStoppedException) {
      return this.parts.buildOutcomeService.toStoppedOutcome(error, run);
    }
    if (error instanceof DomainException) {
      this.parts.workspaceRelativePathService.applyRelativePaths(error, run.pathScope);
    }
    throw error;
  }

  /**
   * A run's starting state: an empty collector, no ignore rules yet, and the start directory as
   * the path scope until discovery finds the workspace.
   */
  private createRun(request: IBuildSourceRequest, lastStage: BuildStage): IBuildRun {
    return {
      collector: this.parts.diagnosticsModule.createCollector(),
      suppressionRules: [],
      lastStage,
      pathScope: this.parts.workspaceRelativePathService.createStartScope(request.startDirectory),
      inputPaths: [],
      configPath: null,
      loaded: null,
      areInputPathsComplete: false,
      model: null,
      skippedMembers: [],
      unusedBrokenReferences: [],
    };
  }

  /**
   * Runs the stages up to the run's last one with one collector, and converts a deliberate stop to
   * an outcome.
   */
  private async run(request: IBuildRequest, run: IBuildRun): Promise<IBuildOutcome> {
    try {
      return await this.runStages(request, run);
    } catch (error) {
      if (error instanceof PipelineStoppedException) {
        return this.parts.buildOutcomeService.toStoppedOutcome(error, run);
      }
      if (error instanceof DomainException) {
        return this.parts.buildOutcomeService.toOutcome(
          request,
          run,
          { ...noTargetsOutcome, error },
          false,
        );
      }
      throw error;
    }
  }

  /**
   * Stages 1 to 9. Right after the SDK model, in `lint` and `build` alike, each generated target's
   * writer reports the shapes it cannot write yet (design §3C).
   */
  private async runStages(request: IBuildRequest, run: IBuildRun): Promise<IBuildOutcome> {
    const { collector, lastStage } = run;
    const { buildSourceService, targetBuildService } = this.parts;
    const loadedSources = await buildSourceService.loadSources(request, run);
    if (loadedSources === null) {
      const outcome = this.parts.buildOutcomeService.toOutcome(
        request,
        run,
        noTargetsOutcome,
        false,
      );
      // A build that stops before the SDK model writes nothing: a failed build step (F42), so
      // `--fail-on never` cannot turn it into a success (ruling G45).
      return lastStage === BuildStage.writeTargets ? { ...outcome, isFailing: true } : outcome;
    }
    const sources = buildSourceService.selectTargets(loadedSources, request.selectedTargets);
    const model = this.buildSdkModel(sources.modelSource, run);
    const { blockedTargets, targetModels, skippedMembers } =
      targetBuildService.reportUnwritableShapes(
        model,
        sources,
        collector,
        request.isSkippingUnsupported === true,
      );
    run.model = model;
    run.skippedMembers = skippedMembers;
    if (lastStage === BuildStage.buildSdkModel) {
      return this.parts.buildOutcomeService.toOutcome(request, run, noTargetsOutcome, true);
    }
    const targetInputs: ITargetBuildInputs = {
      model,
      config: sources.modelSource.config,
      spec: sources.modelSource.spec,
      unusedBrokenReferences: run.unusedBrokenReferences,
      enabledTargets: sources.enabledTargets,
      configuredTargets: this.parts.buildSourceService.listEnabledTargets(
        sources.modelSource.config,
      ),
      blockedTargets,
      targetModels,
      targetOutputPaths: sources.workspace.targetOutputPaths,
      isTestStepSkipped: request.isTestStepSkipped,
      isProjectCheckSkipped:
        request.isProjectCheckSkipped === true ||
        request.isIntegrating ||
        request.scratchOutputRoot !== undefined,
      isWorkspaceCheckSkipped:
        request.isWorkspaceCheckSkipped === true || request.scratchOutputRoot !== undefined,
      isOffline: request.isOffline ?? false,
    };
    return this.writeTargets(request, run, targetInputs);
  }

  /**
   * Builds the SDK model, then reports the broken references of the spec that the model did not
   * read (F1, D240), also when the build of the model stops, and keeps them in the run for the mock
   * spec.
   */
  private buildSdkModel(source: ISdkModelSource, run: IBuildRun): ISdkModel {
    const { referenceResolverService, sdkModelBuilderService } = this.parts;
    try {
      return sdkModelBuilderService.build(source, run.collector);
    } finally {
      run.unusedBrokenReferences = referenceResolverService.reportUnusedBrokenReferences(
        source.spec,
        run.collector,
      );
    }
  }

  /**
   * Stage 9: writes each target, or integrates it under `--integrate`, and turns what happened into
   * the run's outcome.
   */
  private async writeTargets(
    request: IBuildRequest,
    run: IBuildRun,
    targetInputs: ITargetBuildInputs,
  ): Promise<IBuildOutcome> {
    const targetsOutcome = request.isIntegrating
      ? await this.parts.integrationService.integrate(targetInputs, request, run.collector)
      : await this.parts.targetBuildService.buildTargets(targetInputs, run.collector);
    return this.parts.buildOutcomeService.toOutcome(request, run, targetsOutcome, true);
  }
}
