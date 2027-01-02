export { auditedContractRows } from './constants/audited-contract-rows.constant.js';
export { coveringScenarioOutcomes } from './constants/covering-scenario-outcomes.constant.js';
export { cliResultSchemaVersion } from './constants/cli-result-schema-version.constant.js';
export { checkCommandTimeoutMs } from './constants/check-command-timeout.constant.js';
export { childProcessKillGraceMs } from './constants/child-process-kill-grace.constant.js';
export { stainlexVersion } from './constants/stainlex-version.constant.js';
export { createStainlexCore } from './core.module.js';
export { BuildStage } from './enums/build-stage.enum.js';
export { ShapeMemberKind } from './enums/shape-member-kind.enum.js';
export { ConformanceDriverMissingException } from './exceptions/conformance-driver-missing.exception.js';
export { ConformanceFixtureBuildException } from './exceptions/conformance-fixture-build.exception.js';
export { ConformanceBuildVariantUnknownException } from './exceptions/conformance-build-variant-unknown.exception.js';
export { ConformanceRuntimeInvalidException } from './exceptions/conformance-runtime-invalid.exception.js';
export { ConformanceStoppedException } from './exceptions/conformance-stopped.exception.js';
export { ConformancePackageLinkBlockedException } from './exceptions/conformance-package-link-blocked.exception.js';
export { CheckCommandUnavailableException } from './exceptions/check-command-unavailable.exception.js';
export { InitConfigExistsException } from './exceptions/init-config-exists.exception.js';
export { InitConfigInvalidException } from './exceptions/init-config-invalid.exception.js';
export { DiffBuildFailedException } from './exceptions/diff-build-failed.exception.js';
export { LintFixConfigIoException } from './exceptions/lint-fix-config-io.exception.js';
export { LintFixNotConvergingException } from './exceptions/lint-fix-not-converging.exception.js';
export { LintFixTargetNotConfigException } from './exceptions/lint-fix-target-not-config.exception.js';
export { ReleaseRepositoryUrlException } from './exceptions/release-repository-url.exception.js';
export { DependencyOutputMissingException } from './exceptions/dependency-output-missing.exception.js';
export { MissingOutputPathException } from './exceptions/missing-output-path.exception.js';
export { MissingTargetWriterException } from './exceptions/missing-target-writer.exception.js';
export { TargetSelectionInvalidException } from './exceptions/target-selection-invalid.exception.js';
export { ScenarioPatternUnmatchedException } from './exceptions/scenario-pattern-unmatched.exception.js';
export { ToolchainNotFoundException } from './exceptions/toolchain-not-found.exception.js';
export { PythonRuntimeLegInvalidException } from './exceptions/python-runtime-leg-invalid.exception.js';
export {
  pydanticMajorVariable,
  pythonVersionVariable,
  resolvePythonRuntimeLeg,
} from './constants/python-runtime-leg.constant.js';
export { SpecFileNotFoundException, type ITargetOutputPath } from '@stainlex/config';
export { MaturityRung, type IMaturityPosition } from '@stainlex/release';
// The conformance report carries these, and `runConformance` throws `ScenarioInvalidException`, so its
// callers need not import the conformance package.
export {
  ContractRow,
  type IScenarioResult,
  ScenarioInvalidException,
  ScenarioOutcomeKind,
} from '@stainlex/conformance';
// The CLI keeps the package's scenarios and fixtures and points the built fixtures at its cache
// directory (release 0.1, D-6), so it passes these to `createStainlexCore`.
export { defaultConformanceDirectories, type IConformanceDirectories } from '@stainlex/conformance';
// `ChildProcessService.launch()` takes and returns these, so its callers need not import mock-server.
export type { ILaunchedProcess, ILaunchRequest } from '@stainlex/mock-server';
// `ChildProcessService.run()` takes and returns these, so its callers need not import writer-kit.
export type { IChildProcessOutcome, IChildProcessRequest } from '@stainlex/writer-kit';
// `diff`'s outcome carries these, so its callers need not import surface or sdk-model.
export { CompatibilityVerdict, SurfaceChangeKind } from '@stainlex/surface';
export { describeDefaultChange, type ISdkModelDiff } from '@stainlex/sdk-model';
export type { IBuildOutcome } from './interfaces/i-build-outcome.js';
export type { IBuildRequest } from './interfaces/i-build-request.js';
export type { ICommitMessageSource } from './interfaces/i-commit-message-source.js';
export type { ICheckCommandOutcome } from './interfaces/i-check-command-outcome.js';
export type { ICheckCommandRequest } from './interfaces/i-check-command-request.js';
export type { IAcknowledgedBreak } from './interfaces/i-acknowledged-break.js';
export type { IConformanceReport } from './interfaces/i-conformance-report.js';
export type { IConformanceRequest } from './interfaces/i-conformance-request.js';
export type { IDiffBaseline } from './interfaces/i-diff-baseline.js';
export type { IDiffChange } from './interfaces/i-diff-change.js';
export type { IDiffJsonReport } from './interfaces/i-diff-json-report.js';
export type { IDiffOutcome } from './interfaces/i-diff-outcome.js';
export type { IReleaseBreakFinder } from './interfaces/i-release-break-finder.js';
export type { IReleaseBreakScope } from './interfaces/i-release-break-scope.js';
export type { IReleaseStatusOutcome } from './interfaces/i-release-status-outcome.js';
export type { IDiagnosticsDelta } from './interfaces/i-diagnostics-delta.js';
export type { IDiffRequest } from './interfaces/i-diff-request.js';
export type { IDiffTargetChanges } from './interfaces/i-diff-target-changes.js';
export type { ICoreOptions } from './interfaces/i-core-options.js';
export type { ICheckEnvironmentListener } from './interfaces/i-check-environment-listener.js';
export type { IAdoptOutcome } from './interfaces/i-adopt-outcome.js';
export type { IAdoptRequest } from './interfaces/i-adopt-request.js';
export type { IAdoptRecordedRequest } from './interfaces/i-adopt-recorded-request.js';
export type { IMigrateOutcome } from './interfaces/i-migrate-outcome.js';
export type { IMigrateExportCheckRequest } from './interfaces/i-migrate-export-check-request.js';
export type { IMigrateRequest } from './interfaces/i-migrate-request.js';
export type { IConfigKeyClassification } from './interfaces/i-config-key-classification.js';
export type { IInitOutcome } from './interfaces/i-init-outcome.js';
export type { IDocsServeListener } from './interfaces/i-docs-serve-listener.js';
export type { IPreviewOutcome } from './interfaces/i-preview-outcome.js';
export type { IPreviewRequest } from './interfaces/i-preview-request.js';
export type { IInitRequest } from './interfaces/i-init-request.js';
export type { IRelativeWorkspace } from './interfaces/i-relative-workspace.js';
export type { IShapeMember } from './interfaces/i-shape-member.js';
export type { IAppliedPatch } from './interfaces/i-applied-patch.js';
export type { ISkippedMember } from './interfaces/i-skipped-member.js';
export type { ISpecOutcome } from './interfaces/i-spec-outcome.js';
export type { IStainlexCore } from './interfaces/i-stainlex-core.js';
export type {
  IStatusAdminCall,
  IStatusAdminPage,
  IStatusAdminRequest,
} from './interfaces/i-status-admin-client.js';
export type { IStatusBackupRequest } from './interfaces/i-status-backup-request.js';
export type { IStatusCore } from './interfaces/i-status-core.js';
export type { IStatusDoctorRequest } from './interfaces/i-status-doctor-request.js';
export type { IStatusEmergencyPublishOutcome } from './interfaces/i-status-emergency-publish-outcome.js';
export type {
  IStatusEmergencyPublishRequest,
  IStatusEmergencyRequest,
  IStatusPagePlaces,
} from './interfaces/i-status-emergency-request.js';
export type { IStatusInitOutcome } from './interfaces/i-status-init-outcome.js';
export type { IStatusInitRequest } from './interfaces/i-status-init-request.js';
export type { IRunnableStatusConfig } from './interfaces/i-runnable-status-config.js';
export type { IStatusPreviewRequest } from './interfaces/i-status-preview-request.js';
export type { IStatusPublishRequest } from './interfaces/i-status-publish-request.js';
export type { IStatusRestoreOutcome } from './interfaces/i-status-restore-outcome.js';
export type { IStatusRestoreRequest } from './interfaces/i-status-restore-request.js';
export type { IStatusServeRequest } from './interfaces/i-status-serve-request.js';
export type {
  IStatuspageImportOutcome,
  IStatuspageImportRequest,
} from './interfaces/i-statuspage-import-request.js';
export type { IStoreKey } from './interfaces/i-store-key.js';
export type { ITargetsOutcome } from './interfaces/i-targets-outcome.js';
export type { IWorkspaceStatus } from './interfaces/i-workspace-status.js';
export type { IWrittenTarget } from './interfaces/i-written-target.js';
export { CheckCommandRunnerService } from './services/check-command-runner.service.js';
export { createReleaseBreakFinder } from './release.wiring.js';
export { ChildProcessService } from './services/child-process.service.js';
export { CryptoRandom } from './services/crypto.random.js';
export { DiagnosticsDeltaService } from './services/diagnostics-delta.service.js';
export { PreviewBaseNotFoundException } from './exceptions/preview-base-not-found.exception.js';
export { DiffReportService } from './services/diff-report.service.js';
export { StatusAdminUnreachableException } from './exceptions/status-admin-unreachable.exception.js';
export type { StatusAdminClientService } from './services/status-admin-client.service.js';
export { EnvService } from './services/env.service.js';
export { loadForLongRun } from './services/load-for-long-run.function.js';
export { SystemClock } from './services/system.clock.js';
export { ToolchainService } from './services/toolchain.service.js';
export { toolchainModulesVariable } from './constants/external-toolchains.constant.js';
export type {
  IApiChangeResult,
  IApiIncidentChangeResult,
  IApiComponent,
  IApiFoundPage,
  IApiFoundPages,
  IApiIncident,
  IApiLinkedPage,
  IApiPreview,
  IDoctorFinding,
  IDoctorReport,
  IDoctorResult,
  IMadeBackup,
  ISignInLink,
  IStatusExport,
  IFoundSubscriber,
  IImportReport,
  IImportResult,
  IOwnerWords,
  ISubscriberHostTools,
  ISubscriberListExport,
  ISubscriberListImport,
} from '@stainlex/status-server';
// `migrate`'s outcome and `adopt`'s report carry these, so their callers need not import migrate.
export {
  AdoptionCheckOutcome,
  AdoptionLayoutVariant,
  AdoptionRungOutcome,
  AcceptedDriftKind,
  DriftClass,
  HostedServiceStatus,
  ImportFileChangeKind,
  ImportSource,
  importAllowDirtyFlag,
  MigrationKeyStatus,
  UndoShellKind,
  undoShellNames,
  shortHashLength,
} from '@stainlex/migrate';
export type {
  IAdoptionReport,
  IClassifiedKey,
  IImportChecklistItem,
  IImportFileSummary,
  IImportSummary,
  IImportUndo,
  IMigrationFinding,
  IMigrationInputs,
  IMigrationReport,
  IMigrationResult,
  IMigrationStatusCount,
  IMigrationSummary,
} from '@stainlex/migrate';
export {
  diagnosticSchema,
  nullableStringSchema,
  nullValueSchema,
} from './schemas/diagnostic.schema.js';
export { diffResultSchema } from './schemas/diff-result.schema.js';
