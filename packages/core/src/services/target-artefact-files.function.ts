import type { IArtefactsModule } from '@stainlex/artefacts';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  ArtefactKind,
  type IOutputFile,
  isSdkTargetWriter,
  type ISdkTargetWriter,
} from '@stainlex/writer-kit';

import { artefactNames } from '../constants/artefact-names.constant.js';
import type { ISelectedTarget } from '../interfaces/i-selected-target.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';

/**
 * Raises one `Unsupported/BehaviourNotWritten` Warning per artefact the writer's language profile
 * does not provide, so a skipped artefact is never silent (ruling ON-25).
 *
 * @param writer - the target's writer.
 * @param collector - receives the Warnings, in `ArtefactKind` order.
 */
function reportUnwrittenArtefacts(writer: ISdkTargetWriter, collector: DiagnosticCollector): void {
  const { target, languageProfile } = writer;
  const { inapplicableArtefacts = [], writtenArtefacts, owner } = languageProfile.artefactSupport;
  for (const kind of Object.values(ArtefactKind)) {
    if (!writtenArtefacts.includes(kind) && !inapplicableArtefacts.includes(kind)) {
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
 * profile does not provide is not built and is reported (`reportUnwrittenArtefacts`). A writer
 * with no language profile (`isSdkTargetWriter`) gets none, and nothing is reported: it is not an SDK.
 *
 * @param selectedTarget - the writer and the artefacts built from its language profile, so
 *   every target gets them alike, each in its own language.
 * @param inputs - the SDK model and the config.
 * @param mockSpecFile - `scripts/mock-spec.json`, already built for the check's mock server; `null`
 *   for a writer with no language profile.
 * @param collector - receives a Warning per artefact not built, and the breaking-change
 *   workflow's `Config/NotYetHonoured` Warning.
 * @remarks
 * The artefacts read the SDK model alone: the package name, from
 * `targets.<target>.package_name`, which config validation requires of an enabled target (D21)
 * and the artefacts still guard with `MissingPackageNameException`. The package files
 * (`package.json` and the rest for TypeScript) are the writer's own, from its `write`.
 */
export function buildArtefactFiles(
  selectedTarget: ISelectedTarget,
  inputs: ITargetBuildInputs,
  mockSpecFile: IOutputFile | null,
  collector: DiagnosticCollector,
): readonly IOutputFile[] {
  const { writer, artefactsModule } = selectedTarget;
  if (artefactsModule === null || mockSpecFile === null || !isSdkTargetWriter(writer)) {
    return [];
  }
  const { model, config } = inputs;
  const builders: Readonly<Record<ArtefactKind, () => readonly IOutputFile[]>> = {
    [ArtefactKind.organisationFiles]: () =>
      artefactsModule.organisationFilesService.build(model, config),
    [ArtefactKind.license]: () => [artefactsModule.licenseFileService.build(model)],
    [ArtefactKind.migrationGuide]: () => buildMigrationFile(artefactsModule, inputs),
    [ArtefactKind.readme]: () => [artefactsModule.readmeFileService.build(model)],
    [ArtefactKind.apiMd]: () => [artefactsModule.apiMdFileService.build(model)],
    [ArtefactKind.stats]: () => [artefactsModule.statsFileService.build(model)],
    [ArtefactKind.breakingChangeWorkflow]: () =>
      artefactsModule.breakingChangeWorkflowService.build(model, config, collector),
    [ArtefactKind.mockSpec]: () => [mockSpecFile],
  };
  reportUnwrittenArtefacts(writer, collector);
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
function buildMigrationFile(
  artefactsModule: IArtefactsModule,
  inputs: ITargetBuildInputs,
): readonly IOutputFile[] {
  const migrationFile = artefactsModule.migrationFileService.build(inputs.model, inputs.config);
  return migrationFile === null ? [] : [migrationFile];
}
