/**
 * The one HTTP header-name pattern (an RFC 9110 token), owned by `@stainlex/config`, which validates
 * header names in `stainless.yml`. Re-exported so a target, which may import only `sdk-model` and
 * `writer-kit`, checks a header name the SDK model carries against the same pattern.
 */
export { headerNamePattern } from '@stainlex/config';
/**
 * Plain JSON data, owned by `@stainlex/config`. Re-exported for the same reason: the OpenAPI target
 * reads the documents of `IOpenApiPublicationModel` (F32).
 */
export { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
export {
  mockServerBaseUrl,
  mockServerHost,
  mockServerPort,
  testBaseUrlVariable,
} from './constants/mock-server-address.constant.js';
export { toPropertySnakeName } from './constants/property-snake-name.constant.js';
export { defaultInitialisms } from './constants/default-initialisms.constant.js';
export { defaultLicenseName } from './constants/default-license-name.constant.js';
export {
  clientResourceName,
  sharedResourceName,
} from './constants/reserved-resource-names.constant.js';
export {
  bodilessHttpMethods,
  declaresSuccessResponse,
  findSuccessStatus,
  isJsonMediaType,
  jsonMediaType,
  toMediaTypeEssence,
} from './constants/openapi.constant.js';
export {
  resolveNamedJsonAccept,
  resolveNamedJsonMediaType,
  toAcceptMediaType,
  toResponseKind,
} from './constants/media-type-encoding.constant.js';
export {
  isHeaderSentByMethod,
  isParameterFilledBySdk,
  isParameterRequiredInSignature,
  isParamsField,
  isPositionalArgument,
} from './constants/parameter-presence.constant.js';
export { findDeclaredResponseType } from './constants/paginated-response.constant.js';
export {
  applySchemaPropertyOrder,
  orderSchemaFields,
} from './constants/schema-property-order.constant.js';
export {
  isSpreadBody,
  listSpreadBodyFieldNames,
} from './constants/whole-body-placement.constant.js';
export { listComposedBodyFieldNames } from './constants/composed-body.constant.js';
export { noValueConstraints } from './constants/no-value-constraints.constant.js';
export { mergeStrictestConstraints } from './constants/value-constraint-merge.constant.js';
export { listNamedModels, listPartTypes } from './constants/model-reach.constant.js';
export { retryDefaults, timeoutDefaultMs } from './constants/retry-defaults.constant.js';
export {
  type OptionTransportKey,
  optionTransportLocationByKey,
} from './constants/option-transport-keys.constant.js';
export {
  findRootPackageName,
  mcpServerPackageDirectory,
  mcpServerPublishDirectory,
  rootPackageDirectory,
} from './constants/target-package-directory.constant.js';
export { ArrayFormat } from './enums/array-format.enum.js';
export { BrowserState } from './enums/browser-state.enum.js';
export { CliOutputFormat } from './enums/cli-output-format.enum.js';
export { RegistryAuthMethod } from './enums/registry-auth-method.enum.js';
export { HttpMethod } from './enums/http-method.enum.js';
export { ModelWireUse } from './enums/model-wire-use.enum.js';
export { NestedFormat } from './enums/nested-format.enum.js';
export { OptionTransportLocation } from './enums/option-transport-location.enum.js';
export { PackageManager } from './enums/package-manager.enum.js';
export { PaginationKind } from './enums/pagination-kind.enum.js';
export { ParameterLocation } from './enums/parameter-location.enum.js';
export { PrimitiveKind } from './enums/primitive-kind.enum.js';
export { RequestEncoding } from './enums/request-encoding.enum.js';
export { ResponseKind } from './enums/response-kind.enum.js';
export { StreamFormat } from './enums/stream-format.enum.js';
export { StreamingAction } from './enums/streaming-action.enum.js';
export { StreamingMatch } from './enums/streaming-match.enum.js';
export { CredentialRole } from './enums/credential-role.enum.js';
export { SecuritySchemeKind } from './enums/security-scheme-kind.enum.js';
export { TypeReferenceKind } from './enums/type-reference-kind.enum.js';
export { UnmodelledShapeKind } from './enums/unmodelled-shape-kind.enum.js';
export { WebhookKeyEncoding } from './enums/webhook-key-encoding.enum.js';
export type { IArrayTypeReference } from './interfaces/i-array-type-reference.js';
export type { ICasingModel } from './interfaces/i-casing-model.js';
export type { ICodeSnippetModel } from './interfaces/i-code-snippet-model.js';
export type { IBrowserModel } from './interfaces/i-browser-model.js';
export type { IClientModel } from './interfaces/i-client-model.js';
export type { ClientOptionValue, IClientOptionModel } from './interfaces/i-client-option-model.js';
export type { IConstantTypeReference } from './interfaces/i-constant-type-reference.js';
export type { ICustomCasingModel } from './interfaces/i-custom-casing-model.js';
export type { IDeprecationModel } from './interfaces/i-deprecation-model.js';
export type { IDocumentedSchema } from './interfaces/i-documented-schema.js';
export type { IDocumentedSchemas } from './interfaces/i-documented-schemas.js';
export type { IEnumMemberModel } from './interfaces/i-enum-member-model.js';
export type { IEnumTypeReference } from './interfaces/i-enum-type-reference.js';
export type { IEnvironmentModel } from './interfaces/i-environment-model.js';
export type { IHeaderEntryModel } from './interfaces/i-header-entry-model.js';
export type { IMediaTypeModel } from './interfaces/i-media-type-model.js';
export type { IMethodExampleModel } from './interfaces/i-method-example-model.js';
export type { ILocatedMethod } from './interfaces/i-located-method.js';
export type { IMethodModel } from './interfaces/i-method-model.js';
export type { IMethodStreamingModel } from './interfaces/i-method-streaming-model.js';
export type { IMultipartSettingsModel } from './interfaces/i-multipart-settings-model.js';
export type { IStreamingHandlerModel } from './interfaces/i-streaming-handler-model.js';
export type { IMethodPaginationModel } from './interfaces/i-method-pagination-model.js';
export type { IOptionTransportModel } from './interfaces/i-option-transport-model.js';
export type { IPaginationPropertyModel } from './interfaces/i-pagination-property-model.js';
export type { IPaginationSchemeModel } from './interfaces/i-pagination-scheme-model.js';
export type { IModelDefinition } from './interfaces/i-model-definition.js';
export type { IModelTypeReference } from './interfaces/i-model-type-reference.js';
export type { INamingOverrideModel } from './interfaces/i-naming-override-model.js';
export type { IObjectTypeReference } from './interfaces/i-object-type-reference.js';
export type { INestedTypeNameModel } from './interfaces/i-nested-type-name-model.js';
export type { IPackageConstantModel } from './interfaces/i-package-constant-model.js';
export type { IReadmeExampleModel } from './interfaces/i-readme-example-model.js';
export type { IReadmeExampleTypeModel } from './interfaces/i-readme-example-type-model.js';
export type { IReadmeModel } from './interfaces/i-readme-model.js';
export type { IParameterModel } from './interfaces/i-parameter-model.js';
export type { IPrimitiveTypeReference } from './interfaces/i-primitive-type-reference.js';
export type { IObjectConstraintsModel } from './interfaces/i-object-constraints-model.js';
export type { IPropertyModel } from './interfaces/i-property-model.js';
export type { IQuerySettingsModel } from './interfaces/i-query-settings-model.js';
export type { IRequiredAlternativesModel } from './interfaces/i-required-alternatives-model.js';
export type { IResourceModel } from './interfaces/i-resource-model.js';
export type { IWebhookKeyModel } from './interfaces/i-webhook-key-model.js';
export type { IWebhookUnwrapMethodModel } from './interfaces/i-webhook-unwrap-method-model.js';
export type { ILicenseModel } from './interfaces/i-license-model.js';
export type { IRetryPolicyModel } from './interfaces/i-retry-policy-model.js';
export type { IRequestDefaultsModel } from './interfaces/i-request-defaults-model.js';
export type { ISdkModel } from './interfaces/i-sdk-model.js';
export type { IConfiguredTargetModel } from './interfaces/i-configured-target-model.js';
export type { IGoOptionsModel } from './interfaces/i-go-options-model.js';
export type { IGoTargetModel } from './interfaces/i-go-target-model.js';
export type { IPythonHttpLimitsModel } from './interfaces/i-python-http-limits-model.js';
export type { IPythonTargetModel } from './interfaces/i-python-target-model.js';
export type { ICliGoSdkDependencyModel } from './interfaces/i-cli-go-sdk-dependency-model.js';
export type { ICliHomebrewModel } from './interfaces/i-cli-homebrew-model.js';
export type { ICliPublishingModel } from './interfaces/i-cli-publishing-model.js';
export type { ICliTargetModel } from './interfaces/i-cli-target-model.js';
export type { IOpenApiCodeSampleLanguageModel } from './interfaces/i-openapi-code-sample-language-model.js';
export type { IOpenApiCodeSampleModel } from './interfaces/i-openapi-code-sample-model.js';
export type { IOpenApiExactNumberModel } from './interfaces/i-openapi-exact-number-model.js';
export type { IOpenApiPublicationModel } from './interfaces/i-openapi-publication-model.js';
export type { IOpenApiPublishedFileModel } from './interfaces/i-openapi-published-file-model.js';
export type { IOpenApiSourceDocumentModel } from './interfaces/i-openapi-source-document-model.js';
export type { IMethodCliModel } from './interfaces/i-method-cli-model.js';
export type { IMcpCodePermissionsModel } from './interfaces/i-mcp-code-permissions-model.js';
export type { IMcpExposureModel } from './interfaces/i-mcp-exposure-model.js';
export type { IMcpResourceExposureModel } from './interfaces/i-mcp-resource-exposure-model.js';
export type { IMcpDockerPublishingModel } from './interfaces/i-mcp-docker-publishing-model.js';
export type { IMcpOAuthAuthorizationFlowModel } from './interfaces/i-mcp-oauth-authorization-flow-model.js';
export type { IMcpOAuthResourceMetadataModel } from './interfaces/i-mcp-oauth-resource-metadata-model.js';
export type { IMcpServerModel } from './interfaces/i-mcp-server-model.js';
export type { ITypeScriptTargetModel } from './interfaces/i-typescript-target-model.js';
export type { ITargetQueryDefaultModel } from './interfaces/i-target-query-default-model.js';
export type { ITargetPackageModel } from './interfaces/i-target-package-model.js';
export type { IRegistryPublishingModel } from './interfaces/i-registry-publishing-model.js';
export type { ITargetEditionDefaults } from './interfaces/i-target-edition-defaults.js';
export type { ITestSettingsModel } from './interfaces/i-test-settings-model.js';
export type { ISdkModelModule } from './interfaces/i-sdk-model-module.js';
export type { ISdkModelSource } from './interfaces/i-sdk-model-source.js';
export type { ISecurityRequirementModel } from './interfaces/i-security-requirement-model.js';
export type { ISecuritySchemeModel } from './interfaces/i-security-scheme-model.js';
export type { ITargetMessageModel } from './interfaces/i-target-message-model.js';
export type { ITerraformPropertyModel } from './interfaces/i-terraform-property-model.js';
export type { TypeReference } from './interfaces/i-type-reference.js';
export type { IUnionTypeReference } from './interfaces/i-union-type-reference.js';
export type { IUnionVariantModel } from './interfaces/i-union-variant-model.js';
export type { IValueConstraintsModel } from './interfaces/i-value-constraints-model.js';
export type { IUnmodelledShape } from './interfaces/i-unmodelled-shape.js';
export type { IWebSocketMethodModel } from './interfaces/i-web-socket-method-model.js';
export { createSdkModelModule } from './sdk-model.module.js';
export { ExtensionScanService } from './services/extension-scan.service.js';
export { ModelNamingService } from './services/model-naming.service.js';
export { ModelWireUseService } from './services/model-wire-use.service.js';
export { SdkModelBuilderService } from './services/sdk-model-builder.service.js';
export { compareOrdinal, SdkModelDiffService } from './services/sdk-model-diff.service.js';
export { hasPaginatedMethod } from './constants/paginated-method.constant.js';
export { hasStreamingMethod } from './constants/streaming-method.constant.js';
export { describeDefaultChange } from './services/describe-default-change.function.js';
export type { ISdkDefaultChange } from './interfaces/i-sdk-default-change.js';
export type { ISdkMethodChange } from './interfaces/i-sdk-method-change.js';
export type { ISdkMethodEntry } from './interfaces/i-sdk-method-entry.js';
export type { ISdkModelDiff } from './interfaces/i-sdk-model-diff.js';
export { extensionCatalogue } from './constants/extension-catalogue.constant.js';
export { honouredExtensions } from './constants/honoured-extensions.constant.js';
export {
  goreleaserRegistry,
  jsrRegistry,
  npmRegistry,
  pypiRegistry,
} from './constants/package-registries.constant.js';
export type { IErrorResponseModel } from './interfaces/i-error-response-model.js';
export type { IExtensionDefinition } from './interfaces/i-extension-definition.js';
export type { IHonouredExtension } from './interfaces/i-honoured-extension.js';
