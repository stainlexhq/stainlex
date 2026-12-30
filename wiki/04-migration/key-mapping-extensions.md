---
title: Key mapping — x-stainless-* OpenAPI extensions
sources:
  - https://www.stainless.com/docs/openapi/extensions/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/reference/config/ (retrieved 2026-10-28)
  - ../99-method/raw/08-migration-research.md
  - ../99-method/raw/01-config-schema.md
---

# Key mapping — `x-stainless-*` OpenAPI extensions

Stainlex is an open-source SDK generator with the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. It also reads the `x-stainless-*` vendor extensions that Stainless
customers placed inside their OpenAPI spec. This page maps every documented extension, and its documented
sub-keys, to the stainlex feature that owns it. The legend, status values and diagnostic codes are on the
[key mapping hub](key-mapping.md). The full catalogue describing what each extension does is
[OpenAPI extensions](../03-stainless-reference/openapi-extensions.md).

**Sources:**

- The extensions reference, https://www.stainless.com/docs/openapi/extensions/, retrieved 2026-10-28,
  inventoried in [raw 08 §2](../99-method/raw/08-migration-research.md). It documents **26 distinct
  names in 27 placements**; `x-stainless-deprecation-message` appears for both operations and schemas.
- `x-stainless-auth` comes from the config reference's `security_schemes` section
  ([raw 01 §2](../99-method/raw/01-config-schema.md)).
- `x-stainless-go-rename-response-model` comes from the diagnostics reference,
  https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28
  ([raw 07](../99-method/raw/07-reference-research.md)); the extensions page does not list it.

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

**How stainlex reads them.** Extensions are parsed by [F8](../02-spec/f08-openapi-extensions.md) after
transforms ([F5](../02-spec/f05-openapi-transforms.md)) have run. That means an extension added by a
transform behaves exactly like one written in the spec. Each extension's behaviour belongs to the feature
in the Owner column.

An extension stainlex does not recognise is handled the same way as an unknown config key:

- **An unknown `x-stainless-*` name** raises `Config/UndocumentedKey` (Warning).
- **Any other `x-*` key** is ignored, as the OpenAPI specification requires for unknown vendor extensions.

---

## Operation extensions

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `x-stainless-method` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | On an operation. A string `resource.method`, or an object. A `$client` prefix places the method on the client. |
| `x-stainless-method.path` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | Object form. The page says the object takes the same options as a config method; only `path` and `deprecated` are shown. |
| `x-stainless-method.deprecated` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | |
| `x-stainless-snippets` | honoured | [F36](../02-spec/f36-code-samples.md) | 3 | Hand-written per-language snippets that replace generated examples. Language keys seen: python and node; the prose also lists typescript, go, java and kotlin. It is also an **output**: `openapi.code_samples: stainless` writes it. |
| `x-stainless-deprecation-message` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | On an operation or a schema marked `deprecated: true`. The message appears in language deprecation annotations, so it is visible to users. Schema placement is applied by [F7](../02-spec/f07-models-and-naming.md). |
| `x-stainless-examples` | honoured | [F45](../02-spec/f45-docs-site.md) | 3 | Custom docs examples. An object or an array. |
| `x-stainless-examples.title` | honoured | [F45](../02-spec/f45-docs-site.md) | 3 | |
| `x-stainless-examples.request` | honoured | [F45](../02-spec/f45-docs-site.md) | 3 | Per-language code. |
| `x-stainless-examples.response` | honoured | [F45](../02-spec/f45-docs-site.md) | 3 | |

---

## Schema extensions

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `x-stainless-model` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | A string `resource.model`, or an object. Prevents inlining. A `$shared` prefix marks a cross-resource model. |
| `x-stainless-model.path` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `x-stainless-skip` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | `true`, or a list of languages. |
| `x-stainless-model-skip` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | Keeps the schema inline rather than naming it. |
| `x-stainless-model-only` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | The named model exists only for the listed languages. |
| `x-stainless-override-schema` | honoured | [F8](../02-spec/f08-openapi-extensions.md) | 1 | Replaces the schema for SDK generation only. The mock server and docs see the original. |
| `x-stainless-param` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | On a top-level request body schema: `false` means no named params type, and a string gives its name. |
| `x-stainless-empty-object` | honoured | [F19](../02-spec/f19-serialisation-and-presence.md) | 1 | On a schema or a parameter. |
| `x-stainless-any` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | Accepts any JSON value and silences the related warning. |

---

## Naming and enums

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `x-stainless-naming` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | Per-language name overrides; languages seen are go and python. Names are public surface. |
| `x-stainless-naming.*.type_name` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | The only inner key shown on the page. Other inner keys are accepted if they match config naming fields, otherwise they raise `Config/UndocumentedKey`. |
| `x-stainless-variantName` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | On a `oneOf` or `anyOf` member. Interacts with edition `2026-02-23`, where variants prefer the schema `title`. |
| `x-stainless-renameMap` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | On an enum. Maps the new name to the original value. |
| `x-stainless-const` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | On a single-value enum. |
| `x-stainless-nominal` | honoured | [F23](../02-spec/f23-go.md) | 2 | Go only. Makes the enum a distinct type. |
| `x-stainless-enum-deprecations` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | A list parallel to `enum`. |
| `x-enum-descriptions` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | Not an `x-stainless-*` name: a common vendor extension that Stainless read for enum member descriptions, per its spec-requirements page, https://www.stainless.com/docs/openapi/requirements/, retrieved 2026-10-28 ([raw 05](../99-method/raw/05-spec-runtime-research.md), S11). |

---

## Pagination

The purposes listed on the extensions page are: items, next_cursor_field, next_cursor_param,
next_cursor_id_param, previous_cursor_id_param, cursor_item_id, cursor_url_field, offset_count_param,
offset_total_count_field, offset_count_start_field, page_number_param, current_page_number_field and
total_page_count_field. The pagination guide adds has_next_page, max_per_page and previous_cursor_param
([raw 01 §2](../99-method/raw/01-config-schema.md)). Stainlex accepts the union of the two lists.

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `x-stainless-pagination-property` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | On properties inside a `pagination` scheme's `request` or `response`. |
| `x-stainless-pagination-property.purpose` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | |
| `x-stainless-pagination-property.from_header` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | From the pagination guide (raw 01). |
| `x-stainless-pagination-property.is_top_level_array` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | From the pagination guide (raw 01). |
| `x-stainless-pagination-property.required` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | From the pagination guide (raw 01). |

---

## Request behaviour, media types and auth

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `x-stainless-useDefault` | honoured | [F19](../02-spec/f19-serialisation-and-presence.md) | 1 | On a parameter or a top-level schema. Sends the schema `default` when the caller omits the value. This is the documented exception to "the SDK never sends defaults". |
| `x-stainless-soft-required` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | On a parameter only. Required in the signature, so it is public surface. |
| `x-stainless-only` | honoured | [F8](../02-spec/f08-openapi-extensions.md) | 1 | On a media type object. That media type is used only for the listed languages. |
| `x-stainless-auth` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | Inside `security_schemes` (config or spec). |
| `x-stainless-auth.scheme_keyword` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | A custom prefix, such as `Token`. |
| `x-stainless-auth.disable_base64` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | |

---

## Language-specific and Terraform

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `x-stainless-go-rename-response-model` | honoured | [F23](../02-spec/f23-go.md) | 2 | Advised by Stainless's `Go/AddedParamsSuffix` diagnostic: keeps a model's earlier Go name once it starts appearing in responses, so the Go type name stays stable. **UNCONFIRMED:** exact semantics. |
| `x-stainless-typescript-use-array-suffix` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | A legacy, backwards-compatibility name (an `Item` suffix in arrays). Must be honoured exactly, because SDKs that used it already export those names. |
| `x-stainless-terraform-configurability` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | required, computed, optional or computed_optional. |
| `x-stainless-collection-type` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | list (the default) or set. |
| `x-stainless-terraform-always-send` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |

---

## Extensions stainlex writes rather than reads

The OpenAPI target and code-sample export ([F32](../02-spec/f32-openapi-target.md),
[F36](../02-spec/f36-code-samples.md)) write some vendor extensions into the decorated spec instead of
reading them. The names stay exactly as Stainless wrote them, so third-party docs tools keep working:

- `x-codeSamples`, written by every provider except ReadMe and Stainless;
- `x-readme.samples-languages`, written by the ReadMe provider;
- `x-stainless-snippets`, written by the Stainless provider.

These are outputs, so they have no rows above, except `x-stainless-snippets`, which is also an input
([raw 03 §6](../99-method/raw/03-platform-and-workflow.md)).
