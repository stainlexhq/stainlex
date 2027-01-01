// Re-exported so a target, which may import only the SDK model and the writer kit, can give a
// finding its catalogued severity (`ITargetWarning.severity`).
export { DiagnosticSeverity } from '@stainlex/diagnostics';
export { toLfText } from './constants/output-text.constant.js';
export { buildCommentBlock, buildSourceFileHeader } from './constants/comment-block.constant.js';
export {
  singleConformanceBuildVariants,
  singleConformanceRunVariants,
} from './constants/conformance-variants.constant.js';
export { denoPinnedVersion } from './constants/deno-pinned-version.constant.js';
export { initialSdkVersion } from './constants/initial-sdk-version.constant.js';
export { toVersionedGoModulePath } from './constants/versioned-go-module-path.constant.js';
export {
  buildSurfacePositionsFile,
  surfacePositionsFilePath,
} from './constants/surface-positions-file.constant.js';
export { executableSuffix } from './constants/executable-suffix.constant.js';
export { goTarget } from './constants/go-target.constant.js';
export {
  goCacheMissPattern,
  goGoldenToolchainVersion,
  goNoDownloadEnvironment,
  goOfflineEnvironment,
  goToolchainMissPattern,
} from './constants/go-toolchain.constant.js';
export { pyrightGoldenToolchainVersion } from './constants/pyright-toolchain.constant.js';
export { isStreamRead } from './constants/mock-unserved-operation.constant.js';
export { dockerCredentialNames } from './constants/docker-credential-names.constant.js';
export {
  npmWorkflowNodeVersion,
  observedCheckoutActionReference,
  observedCiCheckoutActionReference,
  observedCiSetupGoActionReference,
  observedSetupGoActionReference,
  observedSetupNodeActionReference,
  pinnedCheckoutActionReference,
  pinnedDockerBuildPushActionReference,
  pinnedDockerLoginActionReference,
  pinnedDownloadArtifactActionReference,
  pinnedSetupBuildxActionReference,
  pinnedSetupNodeActionReference,
  pinnedSetupUvActionReference,
  pinnedUploadArtifactActionReference,
} from './constants/github-action-references.constant.js';
export {
  renderCliJobSetupLines,
  renderGoreleaserStepLines,
} from './constants/cli-workflow-steps.constant.js';
export { ryeInstallStepLines, ryeSyncCommand } from './constants/rye-workflow-steps.constant.js';
export { packageManagerCommands } from './constants/package-manager-commands.constant.js';
export {
  brewBootstrapLines,
  buildShellScript,
  scriptOpeningLines,
  stampScriptFileHeader,
} from './constants/shell-script.constant.js';
export { isScriptOutput, mockLogFileName } from './constants/script-output.constant.js';
export { toRequiredValueCause } from './constants/omitted-snippet-cause.constant.js';
export { quoteForShell } from './constants/shell-quote.constant.js';
export {
  renderMockScriptLines,
  renderMockTestPreludeLines,
  renderValidatorFlags,
  steadyCommand,
  steadyPackage,
} from './constants/steady-mock-scripts.constant.js';
export { readmeBlockOmittedCode } from './constants/readme-block-omitted-code.constant.js';
export {
  checkConfigDirectoryToken,
  checkedSdkPathToken,
} from './constants/check-path-token.constant.js';
export { testValueOmittedCode } from './constants/test-value-omitted-code.constant.js';
export {
  describeUndeclaredRequired,
  noFiniteValueReason,
} from './constants/test-value-omission-reason.constant.js';
export { readmeUnitDirectory } from './constants/readme-unit-directory.constant.js';
export { snippetUnitDirectory } from './constants/snippet-unit-directory.constant.js';
export { findHandWrittenCode } from './constants/hand-written-code.constant.js';
export { snippetNames, snippetPropertyPattern } from './constants/snippet-names.constant.js';
export {
  sdkJsonCurlSnippetKey,
  sdkJsonPowerShellSnippetKey,
  sdkJsonCustomSnippetPrefix,
  sdkJsonHttpLanguage,
  listSdkJsonExampleNames,
  toSdkJsonSnippetKey,
} from './constants/sdk-json-snippet-keys.constant.js';
export { listReachedHandlers } from './constants/streaming-handlers.constant.js';
export { isSdkTargetWriter } from './constants/sdk-target-writer-guard.constant.js';
export { requirePackageName } from './constants/target-package.constant.js';
export { typeNameCategory } from './constants/type-name-category.constant.js';
export {
  testValueShapeOwner,
  testValueShapeRows,
} from './constants/test-value-shape-rows.constant.js';
export { listRegistryEntries, toRowShape } from './constants/unwritable-shape-row.constant.js';
export { ArtefactKind } from './enums/artefact-kind.enum.js';
export { CliBodyInput } from './enums/cli-body-input.enum.js';
export { ConformanceCallShape } from './enums/conformance-call-shape.enum.js';
export { GeneratedTypeKind } from './enums/generated-type-kind.enum.js';
export { McpDriverTransport } from './enums/mcp-driver-transport.enum.js';
export { PatternFailure } from './enums/pattern-failure.enum.js';
export { ReadmeSectionKind } from './enums/readme-section-kind.enum.js';
export { RuntimeAdmissionClause } from './enums/runtime-admission-clause.enum.js';
export { SdkJsonSecuritySchemeType } from './enums/sdk-json-security-scheme-type.enum.js';
export { ShapeEvidence } from './enums/shape-evidence.enum.js';
export { TargetCheckStep } from './enums/target-check-step.enum.js';
export { TargetReleaseState } from './enums/target-release-state.enum.js';
export { TestValueKind } from './enums/test-value-kind.enum.js';
export { ToolchainKind } from './enums/toolchain-kind.enum.js';
export { UnwritableShapeKind } from './enums/unwritable-shape-kind.enum.js';
export { ConformanceSeedMissingException } from './exceptions/conformance-seed-missing.exception.js';
export { DuplicateTargetWriterException } from './exceptions/duplicate-target-writer.exception.js';
export { FormatterFailedException } from './exceptions/formatter-failed.exception.js';
export { MissingPackageNameException } from './exceptions/missing-package-name.exception.js';
export { OutputPathNotOwnedException } from './exceptions/output-path-not-owned.exception.js';
export { OutputWriteFailedException } from './exceptions/output-write-failed.exception.js';
export { TargetConfigurationException } from './exceptions/target-configuration.exception.js';
export { UnresolvableToolchainException } from './exceptions/unresolvable-toolchain.exception.js';
export { UnwritableSdkModelException } from './exceptions/unwritable-sdk-model.exception.js';
export type { ICheckConfigContext } from './interfaces/i-check-config-context.js';
export type { IDependencyRelease } from './interfaces/i-dependency-release.js';
export type { ICodeSnippetParts } from './interfaces/i-code-snippet-parts.js';
export type { ICodeSnippetSet } from './interfaces/i-code-snippet-set.js';
export type { IHttpSnippetOutcome } from './interfaces/i-http-snippet-outcome.js';
export type { IChildProcessOutcome } from './interfaces/i-child-process-outcome.js';
export type { IChildProcessRequest } from './interfaces/i-child-process-request.js';
export type { IComposedTypeSource } from './interfaces/i-composed-type-source.js';
export type { IArtefactSupport } from './interfaces/i-artefact-support.js';
export type { ICliCommandEntry } from './interfaces/i-cli-command-entry.js';
export type { ICliCommandMap } from './interfaces/i-cli-command-map.js';
export type { ICliFlagEntry } from './interfaces/i-cli-flag-entry.js';
export type { ICliClientFlagEntry } from './interfaces/i-cli-client-flag-entry.js';
export type { IMcpDriverManifest } from './interfaces/i-mcp-driver-manifest.js';
export type { IConformanceBuildVariant } from './interfaces/i-conformance-build-variant.js';
export type { IConformanceOverlayDefault } from './interfaces/i-conformance-overlay-default.js';
export type { IConformancePrepareCommand } from './interfaces/i-conformance-prepare-command.js';
export type { IConformancePythonEnvironment } from './interfaces/i-conformance-python-environment.js';
export type { IConformanceMethodName } from './interfaces/i-conformance-method-name.js';
export type { IConformanceNameMap } from './interfaces/i-conformance-name-map.js';
export type { IConformanceNamePair } from './interfaces/i-conformance-name-pair.js';
export type { IConformanceWebSocketEntry } from './interfaces/i-conformance-web-socket-entry.js';
export type { IDiscriminatorSetting } from './interfaces/i-discriminator-setting.js';
export type { IDocsSearchExample } from './interfaces/i-docs-search-example.js';
export type { IDocsSearchLanguageEntry } from './interfaces/i-docs-search-language-entry.js';
export type { IDocsSearchMethodEntry } from './interfaces/i-docs-search-method-entry.js';
export type { IDocsSearchReadmeEntry } from './interfaces/i-docs-search-readme-entry.js';
export type { IDeclarationChildren } from './interfaces/i-declaration-children.js';
export type { IGeneratedDeclaration } from './interfaces/i-generated-declaration.js';
export type { IGeneratedMember } from './interfaces/i-generated-member.js';
export type { IGeneratedMethod } from './interfaces/i-generated-method.js';
export type { IGeneratedType } from './interfaces/i-generated-type.js';
export type { IFileSystemEntry } from './interfaces/i-file-system-entry.js';
export type { ILocatedResourceMethod } from './interfaces/i-located-resource-method.js';
export type { IOutputFile } from './interfaces/i-output-file.js';
export type { ISurfacePosition } from './interfaces/i-surface-position.js';
export type { IPackageManagerCommands } from './interfaces/i-package-manager-commands.js';
export type { IPreparedOutput } from './interfaces/i-prepared-output.js';
export type { IKeptScaffold } from './interfaces/i-kept-scaffold.js';
export type { IKeptScaffoldFinding } from './interfaces/i-kept-scaffold-finding.js';
export type { IProjectCheckContext } from './interfaces/i-project-check-context.js';
export type {
  IProjectCheckFinding,
  IProjectCheckResult,
} from './interfaces/i-project-check-result.js';
export type { IProjectCommand } from './interfaces/i-project-command.js';
export type { IScaffoldRule } from './interfaces/i-scaffold-rule.js';
export { ownedFileRecordName } from './constants/owned-file-record.constant.js';
export type { IApiMdMethodOwner } from './interfaces/i-api-md-method-owner.js';
export type { IMethodCall } from './interfaces/i-method-call.js';
export type { IMethodCallTarget } from './interfaces/i-method-call-target.js';
export type {
  MethodCallSuppliedValues,
  MethodCallValueReader,
  MethodCallValues,
} from './interfaces/i-method-call-values.js';
export type { INamedSnippet } from './interfaces/i-named-snippet.js';
export type { IRenderedArgument } from './interfaces/i-rendered-argument.js';
export type { IRuntimeProvenanceEntry } from './interfaces/i-runtime-provenance-entry.js';
export type { IScalarComposition } from './interfaces/i-scalar-composition.js';
export type { ISnippetCheckUnit } from './interfaces/i-snippet-check-unit.js';
export type { ISdkJson } from './interfaces/i-sdk-json.js';
export type { ISdkJsonDeclaration } from './interfaces/i-sdk-json-declaration.js';
export type { ISdkJsonDeclarationRequest } from './interfaces/i-sdk-json-declaration-request.js';
export type { ISdkJsonDiagnostic } from './interfaces/i-sdk-json-diagnostic.js';
export type { ISdkJsonDocs } from './interfaces/i-sdk-json-docs.js';
export type { ISdkJsonLanguageMetadata } from './interfaces/i-sdk-json-language-metadata.js';
export type { ISdkJsonLocatedMethod } from './interfaces/i-sdk-json-located-method.js';
export type { ISdkJsonLocatedModel } from './interfaces/i-sdk-json-located-model.js';
export type { ISdkJsonMethod } from './interfaces/i-sdk-json-method.js';
export type { ISdkJsonErrorResponse } from './interfaces/i-sdk-json-error-response.js';
export type { ISdkJsonHttpMethodDeclaration } from './interfaces/i-sdk-json-http-method-declaration.js';
export type { ISdkJsonMethodDeclaration } from './interfaces/i-sdk-json-method-declaration.js';
export type { ISdkJsonModel } from './interfaces/i-sdk-json-model.js';
export type { ISdkJsonResource } from './interfaces/i-sdk-json-resource.js';
export type { ISdkJsonSecurityRequirement } from './interfaces/i-sdk-json-security-requirement.js';
export type { ISdkJsonSecurityScheme } from './interfaces/i-sdk-json-security-scheme.js';
export type { ISdkJsonSnippet } from './interfaces/i-sdk-json-snippet.js';
export type { ISdkJsonSnippetResponse } from './interfaces/i-sdk-json-snippet-response.js';
export type { ISdkJsonSnippetResponseSet } from './interfaces/i-sdk-json-snippet-response-set.js';
export type { ISdkJsonSnippetSet } from './interfaces/i-sdk-json-snippet-set.js';
export type { ISdkJsonTypeDeclaration } from './interfaces/i-sdk-json-type-declaration.js';
export type { ISdkJsonTypeMember } from './interfaces/i-sdk-json-type-member.js';
export type { ISdkJsonTypeNode } from './interfaces/i-sdk-json-type-node.js';
export type { ISnippetParts } from './interfaces/i-snippet-parts.js';
export type { ISnippetValueSource, SnippetField } from './interfaces/i-snippet-value-source.js';
export type { ICheckWorkspace } from './interfaces/i-check-workspace.js';
export type { ICheckWorkspaceCopy } from './interfaces/i-check-workspace-copy.js';
export type { ITargetCheckCommand } from './interfaces/i-target-check-command.js';
export type { ITargetInspection } from './interfaces/i-target-inspection.js';
export type { ITargetWarning } from './interfaces/i-target-warning.js';
export type { ITargetWriterContext } from './interfaces/i-target-writer-context.js';
export type { ITestAmbiguousValue } from './interfaces/i-test-ambiguous-value.js';
export type { ITestFileValue } from './interfaces/i-test-file-value.js';
export type { ITestListValue } from './interfaces/i-test-list-value.js';
export type { ITestObjectValue } from './interfaces/i-test-object-value.js';
export type { ITestOmittedValue } from './interfaces/i-test-omitted-value.js';
export type { ITestScalarValue } from './interfaces/i-test-scalar-value.js';
export type { ITestValueContext } from './interfaces/i-test-value-context.js';
export type { ITestValueEntry } from './interfaces/i-test-value-entry.js';
export type { ITestValueFindings } from './interfaces/i-test-value-findings.js';
export type { ITestValueMatchScope } from './interfaces/i-test-value-match-scope.js';
export type { ITestValueModule } from './interfaces/i-test-value-module.js';
export type { ITestValueOmission } from './interfaces/i-test-value-omission.js';
export type { ITestValueOutcome } from './interfaces/i-test-value-outcome.js';
export type { ITestValueParts } from './interfaces/i-test-value-parts.js';
export type { TestValue } from './interfaces/i-test-value.js';
export type { IToolCommand } from './interfaces/i-tool-command.js';
export type { IToolEnvironmentVariable } from './interfaces/i-tool-environment-variable.js';
export type { IUnionPart } from './interfaces/i-union-part.js';
export type { IRefusalRegistryEntry } from './interfaces/i-refusal-registry-entry.js';
export type { IUnconfirmedForm } from './interfaces/i-unconfirmed-form.js';
export type { IShapeRefusal } from './interfaces/i-shape-refusal.js';
export type { IUnwritableShape } from './interfaces/i-unwritable-shape.js';
export type { IUnwritableShapeOrigin } from './interfaces/i-unwritable-shape-origin.js';
export type { IUnwritableShapeRow } from './interfaces/i-unwritable-shape-row.js';
export type { IWriterKitModule } from './interfaces/i-writer-kit-module.js';
export type { IWrittenResource } from './interfaces/i-written-resource.js';
export type { IClock } from './ports/clock.port.js';
export type { IConformanceDriver } from './ports/conformance-driver.port.js';
export type { IDeclarationDialect, ReferenceResolver } from './ports/declaration-dialect.port.js';
export type { IFileSystem } from './ports/file-system.port.js';
export type { IFormatter } from './ports/formatter.port.js';
export type { IGeneratedSource } from './ports/generated-source.port.js';
export type { ILanguageProfile } from './ports/language-profile.port.js';
export type { IProcessRunner } from './ports/process-runner.port.js';
export type { IProjectCheck } from './ports/project-check.port.js';
export type { IRandom } from './ports/random.port.js';
export type { ISdkJsonDeclarationWriter } from './ports/sdk-json-declaration-writer.port.js';
export type { ISdkTargetWriter } from './ports/sdk-target-writer.port.js';
export type { ITargetWriter } from './ports/target-writer.port.js';
export type { ITestValueTypeReader } from './ports/test-value-type-reader.port.js';
export type { IToolchain } from './ports/toolchain.port.js';
export { NodeFileSystem } from './services/node.file-system.js';
export { ClientConstructionRenderService } from './services/client-construction-render.service.js';
export { CodeSnippetService } from './services/code-snippet.service.js';
export { toFieldDocumentation } from './constants/documented-field.constant.js';
export { DeclarationTreeService } from './services/declaration-tree.service.js';
export { DocsSearchService } from './services/docs-search.service.js';
export { MethodCallRenderService } from './services/method-call-render.service.js';
export { FieldSelectionService } from './services/field-selection.service.js';
export { HttpSnippetService } from './services/http-snippet.service.js';
export { ModelRenameService } from './services/model-rename.service.js';
export { ObjectVariantService } from './services/object-variant.service.js';
export { PatternCharacterService } from './services/pattern-character.service.js';
export { PatternValueService } from './services/pattern-value.service.js';
export { ScalarMatchService } from './services/scalar-match.service.js';
export { ScalarValueService } from './services/scalar-value.service.js';
export { SnippetCheckUnitService } from './services/snippet-check-unit.service.js';
export { SnippetValueService } from './services/snippet-value.service.js';
export { TestValueCandidateService } from './services/test-value-candidate.service.js';
export { TestValueDeriverService } from './services/test-value-deriver.service.js';
export { TestValueEntryService } from './services/test-value-entry.service.js';
export { TestValueFindingService } from './services/test-value-finding.service.js';
export { TestValueLiteralService } from './services/test-value-literal.service.js';
export { TestValueListService } from './services/test-value-list.service.js';
export { TestValueMatchService } from './services/test-value-match.service.js';
export { TestValueOmissionService } from './services/test-value-omission.service.js';
export { TestValueObjectService } from './services/test-value-object.service.js';
export { TestValueVariantService } from './services/test-value-variant.service.js';
export { WireNameTestValueTypeReader } from './services/wire-name.test-value-type-reader.js';
export { OutputFileWriterService } from './services/output-file-writer.service.js';
export { TargetWriterRegistryService } from './services/target-writer-registry.service.js';
export { createTestValueModule } from './test-value.module.js';
export { createCodeSnippetService, createHttpSnippetService } from './code-snippet.module.js';
export { createWriterKitModule } from './writer-kit.module.js';
