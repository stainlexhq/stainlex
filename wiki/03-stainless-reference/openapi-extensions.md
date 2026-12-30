---
title: OpenAPI extensions — the x-stainless-* catalogue
sources:
  - https://www.stainless.com/docs/openapi/extensions/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/sdks/configure/client/
  - https://www.stainless.com/docs/reference/diagnostics/
  - https://www.stainless.com/docs/reference/editions/
  - https://www.stainless.com/docs/terraform/
  - https://www.stainless.com/docs/docs-integrations/
retrieved: 2026-10-28
---

# OpenAPI extensions — the `x-stainless-*` catalogue

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. Stainless also read vendor extensions placed directly in the OpenAPI spec.
This page lists every one that was documented: where it goes, the shape of its value, what it does, and which
stainlex feature honours it.

The umbrella feature is [F8](../02-spec/f08-openapi-extensions.md). The Owner column names the feature that
implements each individual behaviour.

**Sources.** All retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [X] | https://www.stainless.com/docs/openapi/extensions/ |
| [R] | https://www.stainless.com/docs/reference/config/ |
| [C] | https://www.stainless.com/docs/sdks/configure/client/ |
| [D] | https://www.stainless.com/docs/reference/diagnostics/ |
| [E] | https://www.stainless.com/docs/reference/editions/ |
| [TF] | https://www.stainless.com/docs/terraform/ |
| [DI] | https://www.stainless.com/docs/docs-integrations/ |

## Background

- **Extensions and config can be combined.** Many extensions have a config equivalent, and the two can be
  used together [X].
- **Some exist only as extensions.** A few have no config equivalent at all.
- **They can be added without editing the spec.** Use `openapi.transforms` with a `merge` command
  ([config reference](config-reference-readme-openapi-settings.md)).
- **Precedence when both are set.** A method already configured in `stainless.yml` makes Stainless ignore the
  annotation and raise `Method/XStainlessAlreadyConfigured` [D].

---

## Operation extensions (on Operation Objects)

| Extension | Placement | Value | What it does | Owner |
|---|---|---|---|---|
| `x-stainless-method` | operation | dotted string `resource.sub.method` (prefix `$client.` for client-level), or an object with `path` plus any Method config key | Names the resource and method for the operation, as if it were declared under `resources`. Diagnostics for invalid or duplicate use: `Method/XStainlessInvalid`, `Method/XStainlessInvalidSyntax`, `Method/XStainlessDuplicate`. [X] | [F6](../02-spec/f06-resources-and-methods.md) |
| `x-stainless-snippets` | operation | map of language → code string | Hand-written snippets that replace the generated examples in API docs. It is also the output format of `openapi.code_samples: stainless` [DI]. [X] | [F36](../02-spec/f36-code-samples.md) |
| `x-stainless-deprecation-message` | operation or schema with `deprecated: true` | string | Deprecation text used in docs and language annotations such as Java `@Deprecated`. Without `deprecated: true` it raises `Schema/DeprecationMessageWithoutDeprecation` [D]. [X] | [F6](../02-spec/f06-resources-and-methods.md) |
| `x-stainless-examples` | operation | object or array: title, per-language request code, response | Custom examples shown in the generated API docs. [X] | [F45](../02-spec/f45-docs-site.md) |

## Schema extensions (on Schema Objects)

| Extension | Placement | Value | What it does | Owner |
|---|---|---|---|---|
| `x-stainless-model` | schema | dotted `resource.model` (`$shared.` allowed), or an object with `path` plus any Model config key | Declares the schema as a named model, so it is not inlined everywhere it is used. Invalid syntax raises `Model/XStainlessInvalid` or `Model/XStainlessInvalidSyntax`. [X] | [F7](../02-spec/f07-models-and-naming.md) |
| `x-stainless-skip` | schema (also property or parameter schemas, via transforms) | `true` or a list of languages | Leaves the schema out of every SDK, or out of the listed languages only. [X] | [F7](../02-spec/f07-models-and-naming.md) |
| `x-stainless-model-skip` | schema | `true` or a list of languages | Stops the schema becoming a named model while keeping it as an inline type. [X] | [F7](../02-spec/f07-models-and-naming.md) |
| `x-stainless-model-only` | schema | list of languages | Generates the named model only in the listed languages. [X] | [F7](../02-spec/f07-models-and-naming.md) |
| `x-stainless-override-schema` | schema | a Schema Object | Swaps in a different schema at generation time, for example one that the mock server cannot handle. [X] | [F8](../02-spec/f08-openapi-extensions.md) |
| `x-stainless-param` | top-level request-body schema, or parameter | `false` or a name string | `false` stops a named params type being generated; a string renames that type. [X] | [F7](../02-spec/f07-models-and-naming.md) |
| `x-stainless-empty-object` | schema or parameter | boolean | Marks an object with no properties and `additionalProperties: false` as a deliberately empty object rather than an unknown type. [X] | [F19](../02-spec/f19-serialisation-and-presence.md) |
| `x-stainless-any` | schema | `true` | Confirms that a `{}` schema really means "any JSON value", which silences the diagnostic. [X] | [F7](../02-spec/f07-models-and-naming.md) |

## Naming and enums

| Extension | Placement | Value | What it does | Owner |
|---|---|---|---|---|
| `x-stainless-naming` | schema or property | map language → map of name category (such as `type_name` or `method_argument`) → name | Overrides generated names per language and per usage. [X] | [F7](../02-spec/f07-models-and-naming.md) |
| `x-stainless-variantName` | a variant inside `oneOf`/`anyOf` | string | Names a union variant explicitly. Only a model name ranks above it in variant naming [E]. [X] | [F7](../02-spec/f07-models-and-naming.md) |
| `x-stainless-renameMap` | enum schema | map new name → original value | Gives enum members usable identifiers, for example for numeric values. [X] | [F7](../02-spec/f07-models-and-naming.md) |
| `x-stainless-const` | single-value enum | boolean | Promises the enum will never grow. SDKs may then fill the value in automatically. If the enum has more than one member, `Schema/ConstEnumHasMultipleMembers` is raised. [X] | [F7](../02-spec/f07-models-and-naming.md) |
| `x-stainless-nominal` | enum schema | boolean (alias by default) | Makes the enum a distinct type instead of an alias. Go only. [X] | [F23](../02-spec/f23-go.md) |
| `x-stainless-enum-deprecations` | enum schema | array parallel to `enum`: `false`, `true` or a message | Deprecates individual enum members. [X] | [F7](../02-spec/f07-models-and-naming.md) |

## Pagination

| Extension | Placement | Value | What it does | Owner |
|---|---|---|---|---|
| `x-stainless-pagination-property` | properties inside `pagination[].request` and `pagination[].response` in the config, not in the spec itself | `{purpose, from_header?, is_top_level_array?, required?}` | Gives a field its role in a page scheme. All 17 purposes are listed in the [client and runtime reference](config-reference-client-and-runtime.md). [X][R] | [F13](../02-spec/f13-pagination.md) |

## Request behaviour

| Extension | Placement | Value | What it does | Owner |
|---|---|---|---|---|
| `x-stainless-useDefault` | parameter or schema | boolean | Sends the schema `default` when the caller omits the value. Works on top-level params only. By default, the SDK never sends defaults. [X] | [F19](../02-spec/f19-serialisation-and-presence.md) |
| `x-stainless-soft-required` | parameter only | boolean | Makes the parameter required in the method signature without enforcing it on the wire. [X] | [F6](../02-spec/f06-resources-and-methods.md) |

## Authentication

| Extension | Placement | Value | What it does | Owner |
|---|---|---|---|---|
| `x-stainless-auth` | security scheme, in the spec's `components.securitySchemes` or the config's `security_schemes` | `{scheme_keyword?, disable_base64?}` | `scheme_keyword` replaces the `Authorization` prefix, for example `Token` instead of `Bearer`. `disable_base64` (basic auth only) sends the credentials unencoded. Documented in [R] and [C], not on [X]. | [F11](../02-spec/f11-authentication.md) |

## Language-specific

| Extension | Placement | Value | What it does | Owner |
|---|---|---|---|---|
| `x-stainless-typescript-use-array-suffix` | schema | `true` | Gives the type an `Item` suffix wherever the schema appears as an array element. It exists only so older SDKs keep their names. [X] | [F21](../02-spec/f21-typescript.md) |
| `x-stainless-go-rename-response-model` | schema | `true` | Advised by the `Go/AddedParamsSuffix` diagnostic. It keeps a param-only model's previous Go name after the model starts appearing in responses. Documented only in [D]; its exact semantics are UNCONFIRMED. | [F23](../02-spec/f23-go.md) |

## Terraform extensions

| Extension | Placement | Value | What it does | Owner |
|---|---|---|---|---|
| `x-stainless-terraform-configurability` | property schema | `required`, `optional`, `computed` or `computed_optional` | Overrides the inferred configurability of the attribute. Useful when the API fills in a value whose default the spec does not state. [X][TF] | [F29](../02-spec/f29-terraform.md) |
| `x-stainless-collection-type` | array property | `list` (default) or `set` | Chooses a Terraform list or set attribute. [X] | [F29](../02-spec/f29-terraform.md) |
| `x-stainless-terraform-always-send` | computed or computed-optional property | boolean | Always includes the attribute in update requests, taking the value from state when the user has not set it. [X] | [F29](../02-spec/f29-terraform.md) |

## Media type extensions

| Extension | Placement | Value | What it does | Owner |
|---|---|---|---|---|
| `x-stainless-only` | Media Type Object, for example under `requestBody.content.multipart/form-data` | list of languages | Uses this media type only when generating the listed languages. [X] | [F8](../02-spec/f08-openapi-extensions.md) |

## Where each extension may be placed

| Extension | On schemas | On parameters |
|---|---|---|
| useDefault | yes | yes |
| empty-object | yes | yes |
| soft-required | no | yes |
| param | yes | yes |

Source: [X].

---

## Related, but not `x-stainless-*`

- **Docs-tool extensions.** `x-codeSamples` and `x-readme.samples-languages` are written into the output spec
  by `openapi.code_samples` for third-party docs tools [DI]. See [docs platform](docs-platform.md).

## Gaps (UNCONFIRMED)

- **Webhooks.** The extensions page has a "Webhooks" heading with nothing under it [X]. No webhook extension
  is documented.
- **`x-stainless-snippets` languages.** The example on [X] uses `node`. Whether other target names are
  accepted as keys is UNCONFIRMED.
- **Precedence.** When both are present, the precedence between `x-stainless-naming` and `custom_casings`
  is UNCONFIRMED. It is still unconfirmed after the 2026-11-02 research, which found no source that states it.
- **`x-stainless-naming` placement (researched 2026-11-02).** The documented placements are:
  - schemas, with category `type_name` ([X], and the Java and Python diagnostics);
  - property schemas, with category `property_name` (the `Schema/PropertyNameCollision` diagnostic);
  - property schemas through a `merge` transform, with category `method_argument`.

  Anthropic's spec also places it on inline `anyOf` variants and on array `items`, with categories
  `model_name` and `variant_constructor`, but never with a `typescript` or `node` key. **No source places
  it on an operation**, so that placement is UNCONFIRMED. See
  [raw 09 §4](../99-method/raw/09-m1b-research.md#4-q14-x-stainless-naming-placement-and-precedence).
- **TypeScript output (researched 2026-11-02).**
  - `x-stainless-empty-object` gives a named empty interface in both request and response types.
  - `x-stainless-typescript-use-array-suffix` names the array item as its singular plus `Item`
    (`Request.RequestItem`).
  - `x-stainless-param` on a header parameter's schema renames that argument (`betas`).

  See [TypeScript output observed](typescript-output-observed.md).
- **`x-stainless-auth` precedence.** The config's `security_schemes` overrides the spec's
  `components.securitySchemes` [R], so the config wins when both set it. The client page's example writes
  the spec key as `security_schemes`. That reads as a slip, because the same page uses `securitySchemes`
  elsewhere [C].
- **Count.** 28 extensions are documented in all:
  - 26 on [X];
  - `x-stainless-auth`, from [R] and [C];
  - `x-stainless-go-rename-response-model`, from [D].
