import { join } from 'node:path';

import { type IArtefactsModule, readmeFilePath } from '@stainlex/artefacts';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  DomainException,
} from '@stainlex/diagnostics';
import type { IRegistryPublisher } from '@stainlex/release';
import type { ISdkModel } from '@stainlex/sdk-model';
import {
  ArtefactKind,
  type IOutputFile,
  type ITargetInspection,
  type ITargetWriter,
  TargetConfigurationException,
} from '@stainlex/writer-kit';

import { artefactNames } from '../constants/artefact-names.constant.js';
import { MissingOutputPathException } from '../exceptions/missing-output-path.exception.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { IBuildSources } from '../interfaces/i-build-sources.js';
import type { ISelectedTarget } from '../interfaces/i-selected-target.js';
import type { IWriterArtefacts } from '../interfaces/i-writer-artefacts.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import type { ITargetBuildParts } from '../interfaces/i-target-build-parts.js';
import type { ITargetsOutcome } from '../interfaces/i-targets-outcome.js';
import type { ITargetSkipOutcome } from '../interfaces/i-target-skip-outcome.js';
import type { IUnwritableShapeReport } from '../interfaces/i-unwritable-shape-report.js';
import type { IWrittenTarget } from '../interfaces/i-written-target.js';

/**
 * The write-targets stage of a build: for each target to build, write its files and artefacts into
 * a temporary sibling of its output path, run its lint and test steps there, and replace the output
 * path only when they pass (phase 1 plan, M0 task 11; architecture v2, "a partial write when a target
 * fails").
 *
 * @remarks
 * - A target is built only when it is enabled (listed under `targets`), not `skip: true`, and shipped
 *   (has a registered writer). Its output path is checked for every target before any is written,
 *   so a missing one stops the build with nothing written.
 * - A target whose lint or test step fails is not written: its prepared files are discarded and its
 *   output path keeps the previous output. Only the prepared files are committed, never what a check
 *   left behind. A README block that does not type-check is reported (`ReadmeExample/TypeCheckFailed`)
 *   but does not stop the commit (OD-61); `TargetCheckService` runs the checks.
 * - Targets are built in registry order, never config key order, so the run is the same every time
 *   (P3).
 * - The writer formats its own files (Prettier, in-process). The artefacts are written as their
 *   services produce them, because their bytes are pinned by their own specs.
 * - The test step runs against a mock server started on the SDK's bundled spec, on a free port, so a
 *   developer's own mock on the default port cannot fail the build. The mock is stopped in a
 *   `finally`, so a failing or throwing test step never leaves a Prism process behind.
 * - The test step is skipped when the lint step fails: a test run over code that does not compile
 *   only repeats the same finding. Under `--skip-tests` it is skipped when lint passes too, with a
 *   `Build/TestsSkipped` Note per target built; the lint step still runs and still fails the build.
 * - The checks run from a new directory outside the SDK's tree that holds the target's check-only
 *   configs, which give the toolchain to the checks by absolute path from stainlex's installation
 *   (ruling G42). A build therefore works wherever the SDK is written, with no `node_modules` above
 *   it, and nothing is ever linked into the SDK's tree.
 * - A deliberate failure (`DomainException`) ends the stage and is returned with the targets built
 *   before it, so the caller can report both; anything else is an internal fault and propagates.
 * - Before any of this, at the SDK-model stage of `lint` and `build` alike, each enabled, shipped
 *   target's writer lists the shapes it cannot write yet, each reported as
 *   `Unsupported/NotYetWritten`; such a target is not written and lands in `failedTargets`
 *   (design §3C, G22, G47-I5).
 */
export class TargetBuildService {
  /**
   * @param parts - the writers, the artefacts, the output writer, the check runner and the mock.
   */
  constructor(private readonly parts: ITargetBuildParts) {}

  /**
   * Asks each enabled, shipped target's writer to inspect the SDK model once, and reports each shape
   * it cannot write yet, so `lint` and `build` agree (design §3C). A target with no shape also has
   * its findings reported, each at its own severity, else at Warning (D4); a blocked target has only
   * its Notes and Errors reported, which explain its shapes (`Go/NameNotAllowed`), as it is not
   * written (task 417).
   *
   * @param model - the SDK model.
   * @param sources - the enabled targets, and the spec and config that locate each finding.
   * @param collector - receives one `Unsupported/NotYetWritten` Error per shape, naming the target,
   *   located at the shape's spec node, else at the config key that makes it, else, for a shape no
   *   one key makes (a file path collision), at `targets.<target>` (UNCONFIRMED, D38; ruling M71).
   *   A target whose writer throws `TargetConfigurationException` gets that exception's own code as an
   *   Error instead (`Go/ModulePathConflict`). Under `--skip-unsupported`, one
   *   `Unsupported/Skipped` Warning per member left out instead of its Errors.
   * @param isSkippingUnsupported - `build --skip-unsupported` (design v1 §4.2, task 1313): leave out
   *   each method, model or pagination scheme a target cannot write yet
   *   (`UnsupportedSkipService`), so only a shape of no such member blocks the target.
   * @returns the blocked targets, the model each other target writes and the members left out.
   */
  reportUnwritableShapes(
    model: ISdkModel,
    sources: IBuildSources,
    collector: DiagnosticCollector,
    isSkippingUnsupported: boolean,
  ): IUnwritableShapeReport {
    const report: IUnwritableShapeReport = {
      blockedTargets: [],
      targetModels: [],
      skippedMembers: [],
    };
    for (const { writer } of this.parts.writerArtefacts) {
      if (sources.enabledTargets.includes(writer.target)) {
        const inspection = this.inspectOrReport(writer, model, sources, collector);
        const outcome =
          inspection === null
            ? null
            : this.resolveOutcome(writer, model, inspection, isSkippingUnsupported);
        if (outcome !== null) {
          this.reportInspection(writer, outcome, sources, collector);
        }
        this.addToReport(report, writer.target, outcome);
      }
    }
    return report;
  }

  /**
   * Ends one target's inspection: under `--skip-unsupported`, at the fixed point of its skips
   * (`UnsupportedSkipService`); else the inspection itself, of the SDK model as it is.
   */
  private resolveOutcome(
    writer: ITargetWriter,
    model: ISdkModel,
    inspection: ITargetInspection,
    isSkippingUnsupported: boolean,
  ): ITargetSkipOutcome {
    if (isSkippingUnsupported) {
      return this.parts.unsupportedSkipService.skipUnsupported(writer, model, inspection);
    }
    return { writtenModel: model, inspection, skippedMembers: [] };
  }

  /**
   * Files one target in the report: blocked when its writer refused the config or still lists a
   * shape, else with the model it writes and the members left out of it.
   *
   * @param report - the report so far; extended in place.
   * @param target - the target.
   * @param outcome - its last inspection, or `null` when its writer refused the config.
   */
  private addToReport(
    report: IUnwritableShapeReport,
    target: string,
    outcome: ITargetSkipOutcome | null,
  ): void {
    if (outcome === null || outcome.inspection.shapes.length > 0) {
      report.blockedTargets.push(target);
      return;
    }
    report.targetModels.push({ target, model: outcome.writtenModel });
    report.skippedMembers.push(...outcome.skippedMembers);
  }

  /**
   * Reports one target's inspection: an `Unsupported/Skipped` Warning per member left out, an
   * `Unsupported/NotYetWritten` Error per shape, each with the member it belongs to in the model the
   * writer inspected, then the writer's own findings and, for a target that is written, its
   * unemitted constants.
   *
   * @param writer - the target's writer.
   * @param outcome - the last inspection, the model it read and the members left out.
   * @param sources - the spec and config that locate each finding.
   * @param collector - receives the findings.
   */
  private reportInspection(
    writer: ITargetWriter,
    outcome: ITargetSkipOutcome,
    sources: IBuildSources,
    collector: DiagnosticCollector,
  ): void {
    const { targetFindingMapperService, shapeMemberService } = this.parts;
    const { shapes, warnings, unemittedConstants = [] } = outcome.inspection;
    const findings = [
      ...outcome.skippedMembers.map((skippedMember) =>
        targetFindingMapperService.toSkippedMemberDiagnostic(skippedMember, sources),
      ),
      ...shapes.map((shape) =>
        targetFindingMapperService.toUnwritableShapeDiagnostic(
          writer,
          shape,
          sources,
          shapeMemberService.resolveMember(shape, outcome.writtenModel),
        ),
      ),
      ...warnings
        .filter(
          ({ severity = DiagnosticSeverity.warning }) =>
            shapes.length === 0 || severity !== DiagnosticSeverity.warning,
        )
        .map((warning) =>
          targetFindingMapperService.toTargetWarningDiagnostic(writer, warning, sources),
        ),
      ...(shapes.length === 0 ? unemittedConstants : []).map((name) =>
        targetFindingMapperService.toConstantNotEmittedDiagnostic(writer, name, sources),
      ),
    ];
    findings.forEach((finding) => collector.add(finding));
  }

  /**
   * Inspects the SDK model with one writer, turning a `TargetConfigurationException` (a target's
   * contradictory config, such as the two Go module paths) into its catalogued Error, located at the
   * config key it names, else at `targets.<target>`.
   *
   * @returns the inspection, or `null` when the writer refused the config: the target is blocked.
   */
  private inspectOrReport(
    writer: ITargetWriter,
    model: ISdkModel,
    sources: IBuildSources,
    collector: DiagnosticCollector,
  ): ITargetInspection | null {
    try {
      return writer.inspect(model);
    } catch (error) {
      if (!(error instanceof TargetConfigurationException)) {
        throw error;
      }
      collector.add(
        this.parts.targetFindingMapperService.toConfigurationDiagnostic(error, sources),
      );
      return null;
    }
  }

  /**
   * Builds every selected target.
   *
   * @param inputs - the SDK model, the config, the spec and where each target goes.
   * @param collector - receives a `LinterCommandError` or `TestCommandError` for a failed step, and a
   *   `ReadmeExample/TypeCheckFailed` for each README block that does not type-check.
   * @returns the targets written, the targets whose checks failed or that have an unwritable shape
   *   (`blockedTargets`), and the deliberate failure that stopped the stage, if any: a
   *   `MissingOutputPathException` (nothing written), an `OutputWriteFailedException`, a
   *   `MockServerStartException` or a `CheckCommandUnavailableException` (a missing toolchain).
   * @throws ReadmeBlockCheckOutputException when the README block check's compiler run fails
   *   without naming a README unit (a crash, a timeout, a stop): an internal fault, exit `3`.
   */
  async buildTargets(
    inputs: ITargetBuildInputs,
    collector: DiagnosticCollector,
  ): Promise<ITargetsOutcome> {
    const writtenTargets: IWrittenTarget[] = [];
    const failedTargets: string[] = [];
    try {
      // Sequential on purpose: each target's checks spawn a toolchain, and the mock's free port is
      // only free until the next target asks for one.
      const selectedTargets = this.selectTargets(inputs);
      for (const { writer } of this.listEnabledTargets(inputs)) {
        const selected = selectedTargets.find((candidate) => candidate.writer === writer);
        const writtenTarget = selected
          ? await this.buildTarget(selected, this.withTargetModel(writer.target, inputs), collector)
          : null;
        if (writtenTarget === null) {
          failedTargets.push(writer.target);
        } else {
          writtenTargets.push(writtenTarget);
        }
      }
    } catch (error) {
      if (!(error instanceof DomainException)) {
        throw error;
      }
      return { writtenTargets, failedTargets, error };
    }
    return { writtenTargets, failedTargets, error: null };
  }

  /**
   * Picks the targets to build, in registry order.
   */
  private listEnabledTargets(inputs: ITargetBuildInputs): readonly IWriterArtefacts[] {
    return this.parts.writerArtefacts.filter(({ writer }) =>
      inputs.enabledTargets.includes(writer.target),
    );
  }

  /**
   * Picks the targets that will be written, in registry order, and resolves each one's output path.
   * A blocked target is never written, so it needs no output path: its refusal is the finding (exit
   * `1`), not a usage error about a path it would not have used (M18 task 1314).
   */
  private selectTargets(inputs: ITargetBuildInputs): readonly ISelectedTarget[] {
    return this.listEnabledTargets(inputs)
      .filter(({ writer }) => !inputs.blockedTargets.includes(writer.target))
      .map((writerArtefacts) => {
        const { writer } = writerArtefacts;
        const targetPath = inputs.targetOutputPaths.find(({ target }) => target === writer.target);
        if (targetPath === undefined) {
          throw new MissingOutputPathException(writer.target);
        }
        return { ...writerArtefacts, outputPath: targetPath.outputPath };
      });
  }

  /**
   * Prepares one target, checks it, and commits it only when its checks pass. Its files are the
   * writer's, the artefacts, each of its registry publishers' and the release doctor's (F39, tasks
   * 579 and 582).
   *
   * @returns the written target, or `null` when its checks failed and nothing was written.
   */
  private async buildTarget(
    selectedTarget: ISelectedTarget,
    inputs: ITargetBuildInputs,
    collector: DiagnosticCollector,
  ): Promise<IWrittenTarget | null> {
    const { writer, outputPath, artefactsModule, registryPublishers } = selectedTarget;
    const { outputFileWriterService } = this.parts;
    const sourceFiles = await writer.write(inputs.model, {
      generatorVersion: this.parts.generatorVersion,
    });
    const mockSpecFile = artefactsModule.mockSpecFileService.build(inputs.spec);
    const artefactFiles = this.buildArtefactFiles(selectedTarget, inputs, mockSpecFile, collector);
    const publishFiles = this.listPublishFiles(inputs.model, registryPublishers);
    const prepared = await outputFileWriterService.prepare(outputPath, [
      ...sourceFiles,
      ...artefactFiles,
      ...publishFiles,
    ]);
    const checkOutcome = await this.parts.targetCheckService
      .check(
        {
          selectedTarget,
          model: inputs.model,
          sdkPath: prepared.temporaryPath,
          mockSpecPath: join(prepared.temporaryPath, mockSpecFile.path),
          readmeContent: artefactFiles.find(({ path }) => path === readmeFilePath)?.content ?? null,
          isTestStepSkipped: inputs.isTestStepSkipped,
        },
        collector,
      )
      .catch(async (error: unknown) => {
        // The check's own failure is what the user must see. A temporary directory that cannot be
        // deleted on top of it has a fresh random name, so no later run trips over it.
        await outputFileWriterService.discard(prepared).catch(() => undefined);
        throw error;
      });
    if (checkOutcome === TargetCheckOutcome.failed) {
      await outputFileWriterService.discard(prepared);
      return null;
    }
    await outputFileWriterService.commit(prepared);
    if (inputs.isTestStepSkipped) {
      this.raiseTestsSkippedNote(writer.target, collector);
    }
    return {
      target: writer.target,
      outputPath,
      fileCount: prepared.files.length,
      hasCheckCommands:
        writer.checkCommands.length > 0 && checkOutcome === TargetCheckOutcome.passed,
    };
  }

  /**
   * Gives a target the model it writes: under `--skip-unsupported`, its copy that leaves out what
   * it cannot write yet (task 1313); else the SDK model itself.
   *
   * @param target - the target.
   * @param inputs - the stage's inputs.
   * @returns the inputs with the target's model, which its writer, artefacts and checks read.
   */
  private withTargetModel(target: string, inputs: ITargetBuildInputs): ITargetBuildInputs {
    const targetModel = inputs.targetModels.find((candidate) => candidate.target === target);
    return targetModel === undefined ? inputs : { ...inputs, model: targetModel.model };
  }

  /**
   * Lists the files that publish a target's package: each registry publisher's, then the release
   * doctor's, which is written only when a publisher wrote a file (F39, tasks 579 and 582).
   *
   * @param model - the SDK model.
   * @param registryPublishers - the target's registry publishers.
   * @returns the publish files, none when the package is published nowhere.
   */
  private listPublishFiles(
    model: ISdkModel,
    registryPublishers: readonly IRegistryPublisher[],
  ): readonly IOutputFile[] {
    const registryFiles = registryPublishers.flatMap((publisher) => publisher.listFiles(model));
    return [
      ...registryFiles,
      ...this.parts.releaseDoctorService.listFiles(model, registryPublishers, registryFiles),
    ];
  }

  /**
   * Raises the `Build/TestsSkipped` Note for a target whose output is committed.
   *
   * @remarks
   * Raised only after the commit, so a target that fails to commit leaves no Note: F04 and F42
   * promise one per target built.
   *
   * @param target - the target built without running its tests.
   * @param collector - receives the Note.
   */
  private raiseTestsSkippedNote(target: string, collector: DiagnosticCollector): void {
    collector.add({
      code: 'Build/TestsSkipped',
      severity: DiagnosticSeverity.note,
      message: `The SDK's tests were not run for the ${target} target because of --skip-tests.`,
      location: { spec: null, config: null, surface: null },
      target,
      fix: null,
    });
  }

  /**
   * Raises one `Unsupported/BehaviourNotWritten` Warning per artefact the writer's language profile
   * does not provide, so a skipped artefact is never silent (ruling ON-25).
   *
   * @param writer - the target's writer.
   * @param collector - receives the Warnings, in `ArtefactKind` order.
   */
  private reportUnwrittenArtefacts(writer: ITargetWriter, collector: DiagnosticCollector): void {
    const { target, languageProfile } = writer;
    const { writtenArtefacts, owner } = languageProfile.artefactSupport;
    for (const kind of Object.values(ArtefactKind)) {
      if (!writtenArtefacts.includes(kind)) {
        collector.add({
          code: 'Unsupported/BehaviourNotWritten',
          severity: DiagnosticSeverity.warning,
          message: `The ${target} target does not write ${artefactNames[kind]} yet (${owner}), so its output has none.`,
          location: { spec: null, config: null, surface: null },
          target,
          fix: null,
        });
      }
    }
  }

  /**
   * Builds the files beside the target's source that its language profile provides: README,
   * `api.md`, `.stats.yml`, `LICENSE`, the organisation files (`CONTRIBUTING.md`, `SECURITY.md`,
   * `CODEOWNERS`), `MIGRATION.md` when `node_migration` is set, the breaking-change workflow and
   * script when `codeflow.detect_breaking_changes` is on, and the mock's spec. Each one the
   * profile does not provide is not built and is reported (`reportUnwrittenArtefacts`).
   *
   * @param selectedTarget - the writer and the artefacts built from its language profile, so
   *   every target gets them alike, each in its own language.
   * @param inputs - the SDK model and the config.
   * @param mockSpecFile - `scripts/mock-spec.json`, already built for the check's mock server.
   * @param collector - receives a Warning per artefact not built, and the breaking-change
   *   workflow's `Config/NotYetHonoured` Warning.
   * @remarks
   * The artefacts read the SDK model alone: the package name, from
   * `targets.<target>.package_name`, which config validation requires of an enabled target (D21)
   * and the artefacts still guard with `MissingPackageNameException`. The package files
   * (`package.json` and the rest for TypeScript) are the writer's own, from its `write`.
   */
  private buildArtefactFiles(
    selectedTarget: ISelectedTarget,
    inputs: ITargetBuildInputs,
    mockSpecFile: IOutputFile,
    collector: DiagnosticCollector,
  ): readonly IOutputFile[] {
    const { writer, artefactsModule } = selectedTarget;
    const { model, config } = inputs;
    const builders: Readonly<Record<ArtefactKind, () => readonly IOutputFile[]>> = {
      [ArtefactKind.organisationFiles]: () =>
        artefactsModule.organisationFilesService.build(model, config),
      [ArtefactKind.license]: () => [artefactsModule.licenseFileService.build(model)],
      [ArtefactKind.migrationGuide]: () => this.buildMigrationFile(artefactsModule, inputs),
      [ArtefactKind.readme]: () => [artefactsModule.readmeFileService.build(model)],
      [ArtefactKind.apiMd]: () => [artefactsModule.apiMdFileService.build(model)],
      [ArtefactKind.stats]: () => [artefactsModule.statsFileService.build(model)],
      [ArtefactKind.breakingChangeWorkflow]: () =>
        artefactsModule.breakingChangeWorkflowService.build(model, config, collector),
      [ArtefactKind.mockSpec]: () => [mockSpecFile],
    };
    this.reportUnwrittenArtefacts(writer, collector);
    const { writtenArtefacts } = writer.languageProfile.artefactSupport;
    return Object.values(ArtefactKind)
      .filter((kind) => writtenArtefacts.includes(kind))
      .flatMap((kind) => builders[kind]());
  }

  /**
   * Builds `MIGRATION.md`, only when `node_migration` is set.
   *
   * @param artefactsModule - the target's artefacts.
   * @param inputs - the SDK model and the config.
   * @returns the file, or none when the config sets no migration.
   */
  private buildMigrationFile(
    artefactsModule: IArtefactsModule,
    inputs: ITargetBuildInputs,
  ): readonly IOutputFile[] {
    const migrationFile = artefactsModule.migrationFileService.build(inputs.model, inputs.config);
    return migrationFile === null ? [] : [migrationFile];
  }
}
