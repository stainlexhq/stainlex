---
title: Diagnostics catalogue
sources:
  - https://www.stainless.com/docs/reference/diagnostics/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/quickstart-studio/
  - https://www.stainless.com/docs/sdks/publish/
  - https://github.com/stainless-api/upload-openapi-spec-action
retrieved: 2026-10-28
---

# Diagnostics catalogue

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page catalogues every diagnostic code Stainless documented, explains
the severity scale, and describes how codes are suppressed. Stainlex keeps these codes verbatim so that
existing `diagnostics.ignored` entries keep working ([F4](../02-spec/f04-diagnostics.md),
[P6](../01-principles/principles.md)).

**Sources.** All retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [D] | https://www.stainless.com/docs/reference/diagnostics/ |
| [R] | https://www.stainless.com/docs/reference/config/ |
| [Q] | https://www.stainless.com/docs/quickstart-studio/ |
| [PUB] | https://www.stainless.com/docs/sdks/publish/ |
| [A] | https://github.com/stainless-api/upload-openapi-spec-action |

The meanings below are paraphrased. Messages in [D] carry `{placeholders}` such as the endpoint or schema
path, and most entries also suggest a fix.

## Severities

| Severity | Mark | Meaning [D] | Release guidance [D][PUB] |
|---|---|---|---|
| **Fatal** | F | Generation cannot run at all | — |
| **Error** | E | Undesired or unexpected behaviour, such as code that will not compile or a request that cannot be made [Q] | Fix before a 0.0.1 release; stay alpha or beta while any remain |
| **Warning** | W | Potentially undesired behaviour that harms the user experience without breaking the rest of the SDK | Fix before 1.0.0; stay on 0.0.x while any remain |
| **Note** | N | A possible improvement or misconfiguration | Investigate before 1.0.0; stay on 0.x.y while any are unacknowledged |

The generator always tries to produce output, even when diagnostics are present [Q].

## Suppression and failure thresholds

- **Suppressing in config.** `diagnostics.ignored` maps a code to `true` (suppress everywhere) or to a list of
  `{location, reason}`, `{target, reason}` or plain-string entries [R]. See the [config reference](config-reference.md).
- **Suppressing from editors.** The Studio and the language server offer an "ignore" quick action
  ([platform workflow](platform-workflow.md)).
- **Failing CI.** The GitHub Action's `fail_on` input sets the lowest severity that fails a CI build: `never`,
  `note`, `warning`, `error` or `fatal`. The default is `error` [A].
- **Unknown editions.** An unknown edition raises `Config/UnknownEdition`.

## Counts

[D] documents **218 codes** in **38 sections**: 7 Fatal, 70 Error, 79 Warning and 62 Note.

**Correction to [raw 03](../99-method/raw/03-platform-and-workflow.md):** the Misc section's codes have no
`Misc/` prefix. Only `FormatterCommandError` exists; `Misc/FormatterCommandError` does not.

## Owning feature by category

| Category prefix | Stainlex owner |
|---|---|
| `API`, Misc command errors | [F40](../02-spec/f40-preview-builds-and-ci.md), [F35](../02-spec/f35-tests-and-mock-server.md) |
| `Config`, `Transform` | [F2](../02-spec/f02-config-file.md), [F3](../02-spec/f03-editions.md), [F5](../02-spec/f05-openapi-transforms.md) |
| `Endpoint`, `Method`, `Resource`, `Response` | [F6](../02-spec/f06-resources-and-methods.md) |
| `Model`, `Name`, `Schema` | [F7](../02-spec/f07-models-and-naming.md) |
| `OAS`, `Operation`, `Path`, `Parameter`, `Reference` | [F1](../02-spec/f01-openapi-ingestion.md), [F19](../02-spec/f19-serialisation-and-presence.md) |
| `ClientOpt`, `Environment` | [F10](../02-spec/f10-client-and-environments.md) |
| `Security` | [F11](../02-spec/f11-authentication.md) |
| `Pagination` | [F13](../02-spec/f13-pagination.md) |
| `Streaming`, `WebSocket` | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `Webhook` | [F17](../02-spec/f17-webhooks.md) |
| `Unsupported` | [F20](../02-spec/f20-target-contract.md) |
| `TypeScript`, `Python`, `Go`, `Java`, `Ruby`, `Php`, `CSharp` | F21–F28, for example [F21](../02-spec/f21-typescript.md) |
| `Terraform`, `CLI`, `MCP`, `Sql` | [F29](../02-spec/f29-terraform.md), [F30](../02-spec/f30-cli-target.md), [F31](../02-spec/f31-mcp-server.md), [F33](../02-spec/f33-sql-target.md) |
| `Readme`, `ReadmeExample` | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |

## Every documented code

| Code | Sev | Meaning (paraphrased) |
|---|---|---|
| `API/AppNotAuthorized` | E | The Stainless GitHub App lacks authorisation; it must be re-authorised. |
| `CLI/UnsupportedMethodType` | W | A method that is not HTTP is left out of the CLI. |
| `CLI/UnsupportedCookie` | W | A method with cookie params is left out of the CLI. |
| `CLI/UnsupportedContentType` | W | A method whose content type the CLI cannot send is left out. |
| `CSharp/CollapsedUnionHasRedundantModel` | N | A union reduces to its enum variant and both are models; only the enum model is used. |
| `CSharp/SchemaUnionDiscriminatorMissing` | N | A union with several object variants has no discriminator. |
| `ClientOpt/UnnecessarilyRequired` | W | A security client option is marked required when it need not be. |
| `ClientOpt/NotFound` | W | An unknown client option is referenced and ignored. |
| `Config/OpenAPIReferenceInvalid` | E | A config value points at an invalid spec location. |
| `Config/UnknownEdition` | E | The edition value is not one of the known editions. |
| `Config/Deprecated` | N | A config key has been renamed; the old name will be rejected in future. |
| `Endpoint/NotHttp` | E | A configured endpoint string is not a valid `verb /path`; it is skipped. |
| `Endpoint/NotFound` | E | A configured endpoint does not exist in the spec; it is skipped. |
| `Endpoint/NotSpecified` | E | The endpoint is listed in `unspecified_endpoints`, so no code is generated. Same message as `IsIgnored`. |
| `Endpoint/BothSpecifiedAndUnspecified` | E | The endpoint is both ignored and configured; it is still generated. |
| `Endpoint/NotConfigured` | N | A spec endpoint is missing from the config and is skipped. |
| `Endpoint/IsIgnored` | N | The endpoint is deliberately ignored through `unspecified_endpoints`. |
| `Environment/InvalidURL` | E | An environment URL template cannot be parsed. |
| `Environment/ProtocolRelativeURL` | N | An environment URL has no scheme (`//host`). |
| `Go/DuplicateVariantNameForUnion` | E | Two union variants map to the same Go name. |
| `Go/SnippetNotValid` | E | A Go example snippet is invalid. |
| `Go/AddedParamsSuffix` | W | A model's param type gained a `Param` suffix in Go; `x-stainless-go-rename-response-model` may be needed. |
| `Go/SchemaVariantRequiresDiscriminator` | W | A union variant lacks the discriminator property. |
| `Go/SchemaVariantTypeNotSupported` | W | Go does not yet support this variant type. |
| `Go/MultipleFormatsInUnion` | N | Union variants use different string formats. |
| `Go/DuplicateVariantDeserializationConditions` | N | Two variants deserialise under the same condition, so one can never be chosen. |
| `Go/SchemaUnionDiscriminatorMissing` | N | An object union has no discriminator. |
| `Go/NameNotAllowed` | N | A name is not allowed in Go; the reason is given. |
| `Java/UnsupportedAliasModel` | E | Alias models are not supported for Java or Kotlin and must be removed. |
| `Java/NameIsReserved` | W | A schema name clashes with a reserved name and is renamed. |
| `Java/NestedAndParentClassNamesConflict` | W | A nested class has the same name as a parent class and is renamed. |
| `Java/NameNotAllowed` | N | A name is not allowed in Java. |
| `Java/SchemaUnionDiscriminatorMissing` | N | An object union has no discriminator. |
| `Java/CollapsedUnionHasRedundantModel` | N | Same issue as the C# collapsed-union diagnostic, for Java and Kotlin. |
| `MCP/NoToolsEnabled` | E | Every MCP tool is switched off; at least one is required. |
| `Method/InvalidBinaryUpload` | E | An upload endpoint is defined incorrectly. |
| `Method/NameNotValid` | E | A method name is invalid. |
| `Method/XStainlessInvalid` | E | An `x-stainless-method` value is invalid. |
| `Method/MatchedMultiplePages` | W | Several pagination schemes match; the extras are ignored. |
| `Method/PaginatedWithoutMatchingScheme` | W | A method is marked paginated but no scheme matches. |
| `Method/ExpectedMatchPaginationScheme` | W | The named scheme does not match the method. |
| `Method/ExpectedNoPagination` | W | A scheme matched unexpectedly; pagination is skipped. |
| `Method/MissingEnvelopeUnwrap` | W | The configured unwrap property is missing, so unwrapping is off. |
| `Method/AmbiguousEnvelopeUnwrap` | W | Several properties match for unwrapping, so it is turned off. |
| `Method/PathNotValid` | W | A path does not start with `/`; the method is skipped. |
| `Method/RequestBodyNotSupported` | W | A GET endpoint has a request body. |
| `Method/XStainlessDuplicate` | W | A duplicate `x-stainless-method` is skipped. |
| `Method/XStainlessAlreadyConfigured` | W | The annotation is ignored because config already defines the method. |
| `Method/XStainlessInvalidSyntax` | W | An endpoint with a malformed `x-stainless-method` is ignored. |
| `Method/OptionalBinaryRequestBody` | N | An optional binary upload body was made required. |
| `Method/PathHasRepeatedComponent` | N | A path repeats a component, which is probably a mistake. |
| `Method/BodyRootParamUnnamed` | N | Check the fallback name chosen for the body params. |
| `Method/DefinesBaseURLWithMultipleEnvironments` | N | An operation-level server URL overrides every environment. |
| `Model/NotFound` | E | A model's path is missing from the spec and is ignored. |
| `Model/GeneratedNameClash` | E | Generated names clash and may not compile. |
| `Model/DuplicateName` | E | A model name is already taken; the model is skipped. |
| `Model/XStainlessInvalid` | E | An `x-stainless-model` value is invalid. |
| `Model/XStainlessInvalidSyntax` | W | An `x-stainless-model` value is malformed. |
| `Model/ParamsSuffixNameClash` | W | `no_params_suffix` is ignored to avoid a clash. |
| `Model/DuplicateDefinition` | W | A schema declared as two models; the duplicate is ignored. |
| `Model/IsConstant` | N | A single-value schema is a model, so it will not be filled in automatically. |
| `Model/Recommended` | N | A schema should become a model, usually because it is repeated. |
| `Model/NeedsRename` | N | A model name could be improved; a suggestion is given. |
| `Model/IsIndirect` | N | Config points at a `$ref` wrapper that could point to its target directly. |
| `Name/Collision` | W | A generated name in some language may be undesirable. |
| `Name/NotSnakeCase` | N | A config name is not snake_case. |
| `Name/Renamed` | N | Names were changed to satisfy language rules. |
| `OAS/ReferenceNotFound` | E | A `$ref` target is missing from the spec. |
| `OAS/NotValid` | E | Invalid spec content at a path. |
| `OAS/InvalidExample` | N | An example does not match its schema. |
| `OAS/InvalidUnionExample` | N | An example matches no union variant. |
| `OAS/InvalidDefault` | N | A default does not fit its schema and is ignored. |
| `Operation/PathTemplateVariableMissingParameter` | W | A path template variable has no parameter. |
| `Pagination/MissingProperty` | E | The field for a purpose cannot be inferred because more than one candidate exists. |
| `Pagination/UnsupportedPurposePlacement` | E | A purpose is set somewhere other than an object property. |
| `Pagination/UnsupportedItemsSchemaType` | E | The items field is not an array. |
| `Pagination/UnusedPurposeConfig` | E | A purpose is declared but never used. |
| `Pagination/DuplicatePurpose` | E | A purpose is declared more than once. |
| `Pagination/ExpectedItemsToBeObject` | E | The paginated items are not objects. |
| `Pagination/ExpectedHasNextPageToBeBoolean` | E | `has_next_page` is not a boolean. |
| `Pagination/DuplicateName` | W | Two schemes share a name; the duplicate is ignored. |
| `Pagination/NotConfigured` | N | No pagination is configured; confirm the API returns no pages. |
| `Parameter/SchemaTypeNotValid` | E | A path param has an unsupported type. |
| `Parameter/MissingBrackets` | E | An array query param lacks the `[]` suffix that other array params use. |
| `Parameter/NotFound` | W | An unknown name in `positional_params` is ignored. |
| `Parameter/NotValid` | W | A parameter is invalid; the reason is given. |
| `Parameter/DuplicateNames` | W | Duplicate params were renamed. |
| `Parameter/ShadowedName` | W | A param is dropped because a `name[]` variant shadows it. |
| `Parameter/BracketsFormatNotSet` | W | A `name[]` param is present but the brackets array format is not set. |
| `Parameter/MissingName` | W | A param without a name is ignored. |
| `Parameter/MissingSchema` | W | A param without a schema defaults to string. |
| `Parameter/InvalidLocation` | W | A param with an invalid `in` is ignored. |
| `Parameter/Duplicate` | W | A duplicate param is ignored. |
| `Parameter/NameHasBrackets` | N | A trailing `[]` was removed from the SDK name. |
| `Parameter/PathIsOptional` | N | Optional path params are unsupported and treated as required. |
| `Parameter/PathIsNullable` | N | Nullable path params are unsupported. |
| `Parameter/PathTemplateVariableMissing` | N | A path param has no template variable and is ignored. |
| `Parameter/HeaderIsNullable` | N | Nullable header params are unsupported. |
| `Path/RepeatedTemplateVariable` | N | A path repeats a template variable. |
| `Php/UnnamedType` | N | PHP could not choose a meaningful type name, so a placeholder is used. |
| `Python/PackageNameNotAllowed` | E | The Python package name is invalid. |
| `Python/RequestParamShadowsDefault` | E | A param shadowed a request option and was renamed. |
| `Python/PyPiPackageNameDeprecated` | W | `publish.pypi.package_name` is deprecated; use `project_name`. |
| `Python/PublishingWithoutOIDC` | W | PyPI publishing does not use trusted (OIDC) publishing. |
| `Python/DuplicateDeclaration` | W | Two Python types have the same name. |
| `Python/NameNotAllowed` | N | A name is not allowed in Python. |
| `Readme/MissingStreamingSnippet` | W | Streaming is configured but there is no streaming README example. |
| `Readme/MissingPaginationSnippet` | W | Pagination is configured but there is no pagination README example. |
| `ReadmeExample/CustomConfigNotValid` | E | A custom example check is misconfigured (`run_check_in_path` has no path). |
| `ReadmeExample/MethodNotPaginated` | W | The pagination example uses a method that is not paginated. |
| `ReadmeExample/MethodNotStreaming` | W | The streaming example uses a method that does not stream. |
| `ReadmeExample/MissingNestedParam` | W | The nested-params example has no nested object; an alternative is suggested. |
| `ReadmeExample/MissingParam` | N | An example omits a required param. |
| `ReadmeExample/InvalidParameter` | N | An example value does not match its schema. |
| `ReadmeExample/ReadOnlyProperty` | N | An example sends a read-only property. |
| `ReadmeExample/UnknownProperty` | N | An example passes a param the method does not have. |
| `ReadmeExample/UnknownResponseProperty` | N | `response_property` is not on the response. |
| `Reference/NotFound` | E | A reference cannot be resolved. |
| `Reference/NotASchema` | E | A reference resolves to something that is not a schema. |
| `Resource/NotFound` | E | A resource path is missing from the config. |
| `Resource/HasEmptyName` | E | A resource name is empty or blank. |
| `Resource/HasConflict` | E | A resource name conflicts with another. |
| `Response/TypeNotObjectForEnvelope` | E | Envelope unwrapping is set but the response is not an object. |
| `Response/UnsupportedHeaderType` | E | A response header schema is not a primitive type. |
| `Response/UnsupportedContentType` | N | A response content type is unsupported. |
| `Response/SchemaTypeNotValidForText` | N | A text content type has a schema that is not a string. |
| `Ruby/PaginationTypeUnsupported` | E | Ruby does not support this page type yet. |
| `Ruby/UnexpectedParams` | E | Ruby cannot generate a method for these params. |
| `Ruby/UnimplementedType` | W | Ruby passes this type through untyped. |
| `Ruby/MultipleNamedModelsInIntersection` | W | Ruby supports only one named model per intersection. |
| `Ruby/DuplicateEnumName` | W | Enum members collide in Ruby and were renamed. |
| `Ruby/UnnamedType` | N | Ruby uses a placeholder type name. |
| `Ruby/NameShadowedBuiltin` | N | A method was renamed so it does not shadow a Ruby builtin. |
| `Ruby/NameNotAllowed` | N | An illegal Ruby identifier was renamed. |
| `Schema/InconsistentEnumMembers` | E | Enum members have different types. |
| `Schema/RecursiveMustBeModel` | E | A recursive schema that is not a model is ignored. |
| `Schema/DirectlyReferencesSelf` | E | A schema that is its own `$ref` is ignored. |
| `Schema/ExternalReference` | E | A `$ref` points outside the spec (a file or URL) and cannot be resolved. |
| `Schema/TypeNotValid` | E | The schema type is unsupported. |
| `Schema/CannotInferEnumMemberName` | E | No valid name can be made for an enum member in some language. |
| `Schema/PropertyNameCollision` | E | Two properties render to the same name in some language. |
| `Schema/EnumIsAmbiguous` | W | An enum that contains only `null` is ignored. |
| `Schema/ConstEnumHasMultipleMembers` | W | `x-stainless-const` on a multi-member enum is ignored. |
| `Schema/TypeMissing` | W | No type can be inferred. |
| `Schema/PatternNotValid` | W | An invalid regex pattern is ignored and may break tests. |
| `Schema/EnumDescriptionNotValid` | W | An enum description is malformed; the reason is given. |
| `Schema/CannotInferName` | W | A schema got a placeholder name. |
| `Schema/CannotInferUnionVariantName` | W | A union variant got a placeholder name. |
| `Schema/DeprecationMessageWithoutDeprecation` | W | A deprecation message is set but the schema is not deprecated. |
| `Schema/ConstAndEnumMismatch` | W | `const` and `enum` disagree; the outcome is stated. |
| `Schema/DiscriminatedUnionVariantMissingProperty` | W | A variant lacks the discriminator property. |
| `Schema/ObjectHasNoProperties` | N | An object has no type information. |
| `Schema/EnumHasOneMember` | N | Confirm that a one-member enum is intended. |
| `Schema/DeprecatedWithoutMessage` | N | A schema is deprecated but has no message. |
| `Schema/StringFormatNotSupported` | N | A string format is unsupported. |
| `Schema/ArrayMissingItems` | N | An array has no `items`. |
| `Schema/IsAmbiguous` | N | A schema has no type. |
| `Schema/EnumMemberTypeNotValid` | N | An enum member is not a primitive. |
| `Schema/EnumDuplicateMembers` | N | An enum repeats members. |
| `Schema/MultipleEnumMemberTypes` | N | Enum members have mixed types; `anyOf` is likely intended. |
| `Schema/RequiredPropertyNotDefined` | N | `required` names properties that are not defined. |
| `Security/SchemeNotFound` | E | A referenced security scheme does not exist. |
| `Security/InvalidSchemeRole` | E | An `auth.role` is not valid for the scheme. |
| `Security/DigestAuthNotSupported` | W | Digest auth is skipped on targets that do not support it. |
| `Security/SchemeNotValid` | W | An invalid security config is skipped. |
| `Security/MissingConfiguration` | N | No valid root `security` exists, so the SDKs have no auth. |
| `Sql/TooManyFunctionArgs` | W | A SQL function would exceed PostgreSQL's 100-argument limit and is not generated. |
| `Streaming/UnsupportedParamsStructure` | E | A streaming method's params are a union, which is unsupported. |
| `Streaming/DuplicateFallthroughEvents` | W | More than one fallthrough handler exists, so all are ignored. |
| `Streaming/ConflictingEventTypeHandling` | W | Several handlers share an event type, so all are ignored. |
| `Streaming/CannotInferParamsName` | N | No params type name can be inferred, so a default is used. |
| `Terraform/ResourceCannotBeInferred` | E | A Terraform resource cannot be built. |
| `Terraform/ResourceHasAmbiguousProperties` | E | A resource has untyped properties. |
| `Terraform/UnknownInUnion` | E | A union variant with an undefined type is skipped. |
| `Terraform/UnsupportedAttributeRendering` | E | An attribute type cannot be rendered as a positional Go SDK param, so it is skipped. |
| `Terraform/UnsupportedRequest` | W | A method's request type is unsupported. |
| `Terraform/UnsupportedResponse` | W | A method's response type is unsupported and ignored. |
| `Terraform/UnsupportedDeleteBehaviorUnspecified` | W | There is no delete operation and `unsupported_delete_behavior` is not set. |
| `Terraform/ResourceHasNamingCollision` | W | A property name collides with another attribute. |
| `Terraform/DataSourceAttributeTypeMismatch` | W | Request and response types differ, so the request type is used. |
| `Terraform/UnsupportedQueryType` | W | A query property type is unsupported in Terraform. |
| `Terraform/XStainlessAlwaysSendInvalid` | W | `x-stainless-terraform-always-send` is not allowed here and is ignored. |
| `Terraform/XStainlessConfigurabilityInvalid` | W | The configurability value is not one of the four allowed values. |
| `Terraform/XStainlessCollectionInvalid` | W | `x-stainless-collection-type` is not allowed here and is ignored. |
| `Terraform/PotentiallyConfusingPaginationAttribute` | N | A property looks like a pagination field that should be hidden. |
| `Transform/Failed` | E | A transform command failed. |
| `Transform/Useless` | N | A transform changed nothing and can be removed. |
| `TypeScript/NpmPackageNameNotValid` | E | The npm package name is invalid. |
| `TypeScript/PublishingWithoutOIDC` | W | npm publishing does not use trusted (OIDC) publishing. |
| `Unsupported/WebSocketEventVariantIsNotAnObject` | W | A WebSocket event variant that is not an object is skipped. |
| `Unsupported/WebSocketEventDiscriminatorValue` | W | A discriminator value that is not a string produces no types. |
| `Unsupported/SkipAndOnly` | W | Both `skip` and `only` are set; only `skip` applies. |
| `Unsupported/StubMethod` | N | Stub methods are unsupported for a language. |
| `Unsupported/WebhookUnwrap` | N | Webhook-unwrap tests are unsupported for a language. |
| `Unsupported/WebSocketMethod` | N | WebSocket methods are unsupported for a language. |
| `WebSocket/EventSchemaIsNotAUnion` | E | An event schema is not a union, so no event types are generated. |
| `WebSocket/EventSchemaIsNotADiscriminatedUnion` | E | An event union has no discriminator. |
| `WebSocket/MultipleMethodsOnResource` | E | A resource has more than one WebSocket method. |
| `WebSocket/EventMissingDiscriminator` | W | An event without the discriminator property is skipped. |
| `WebSocket/EventDiscriminatorNotAnEnum` | W | An event whose discriminator is not an enum is skipped. |
| `WebSocket/DependenciesRequiredButNoEndpoints` | W | WebSocket dependencies are required but there are no WebSocket endpoints. |
| `Webhook/OASWebhooksMissing` | E | The spec has no `webhooks` section, so the unwrap method is skipped. |
| `Webhook/OperationNotFound` | E | An event type names a webhook operation that does not exist. |
| `Webhook/UnsupportedContentType` | E | A webhook operation has no JSON body. |
| `BootstrapCommandError` | F | The bootstrap command failed after generation. |
| `FormatterCommandError` | F | The formatter failed after generation. |
| `FatalError` | F | Unexpected generator failure. |
| `UserGeneratedFatalError` | F | The build failed because of a config or spec error. |
| `OpenAPISpecFatalError` | F | The spec cannot be parsed. |
| `MissingDependencySDK` | F | A target depends on another SDK that is not configured; for example, Terraform and CLI need Go. |
| `NoHTTPMethodFound` | F | No endpoints are configured, so there is nothing to generate. |
| `InvalidInternalState` | E | Internal generator error; retry. |
| `BuildCommandError` | E | A build command failed and generation stopped. |
| `LinterCommandError` | E | The linter reported issues. |
| `TestCommandError` | E | The tests reported an error. |
| `LinkCommandError` | E | A link step failed. |
| `UnlinkCommandError` | E | An unlink step failed. Its message duplicates the link error's. |
| `InvalidInternalStateWarning` | W | Something unexpected happened, but the output is still correct. |

## Open items (UNCONFIRMED)

- **Missing codes.** [D] may not list every code the generator emitted. Codes seen only in real build logs
  were not collected.
- **Unexplained keys.** `run_check_in_path` and `no_params_suffix` appear only inside diagnostic messages. Their
  config shape is unknown.
- **Link commands.** The exact meaning of the `Link` and `Unlink` command steps is not documented.
