---
title: Key mapping — resources, methods and models
sources:
  - https://www.stainless.com/docs/reference/config/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/configure/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/configure/webhooks/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/configure/websockets/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/terraform/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/cli/ (retrieved 2026-10-28)
  - ../99-method/raw/01-config-schema.md
---

# Key mapping — resources, methods and models

Stainlex is an open-source SDK generator with the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page maps every documented key under `resources` to the stainlex
feature that owns it. That covers resources, sub-resources, the four method variants and models. The
legend, status values and diagnostic codes are on the [key mapping hub](key-mapping.md).

**Source for every row:** the Stainless config reference, https://www.stainless.com/docs/reference/config/,
retrieved 2026-10-28, as inventoried in [raw 01 §2](../99-method/raw/01-config-schema.md). Archive copies
are at `https://web.archive.org/web/2026*/<url>`.

**Why this section matters most for parity.** Every key here either names something users call or shapes
its parameters. Each is therefore part of the [public surface](../00-orientation/glossary.md). A
resource-level key that stainlex mishandles is a breaking change, never a cosmetic difference
([output parity](output-parity.md)).

`resources.*` also matches `resources.*.subresources.*` to any depth, because sub-resources share the
resource shape.

---

## Resources

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `resources.$client` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | Methods placed directly on the client. |
| `resources.$shared` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | Models only. A method here raises an error, as it did in Stainless. |
| `resources.*` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | Resource name, which is public surface. |
| `resources.*.methods` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | |
| `resources.*.models` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `resources.*.subresources` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | Recursive. |
| `resources.*.description` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | |
| `resources.*.custom` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | `true` means the resource is hand-written rather than generated ([config reference](../03-stainless-reference/config-reference-resources.md)). F6 skips generating it; the hand-written code itself is preserved by [F37](../02-spec/f37-custom-code-preservation.md). |
| `resources.*.standalone_api` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | `true` drops this resource's and its parents' names from generated type names, so type names are public surface ([config reference](../03-stainless-reference/config-reference-resources.md)). |
| `resources.*.use_namespace_in_type_names` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `resources.*.deprecated` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | A string, or a per-language map. |
| `resources.*.document` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | Inclusion in `api.md` and the docs. **UNCONFIRMED:** whether it affects anything other than docs. |
| `resources.*.mcp` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | A boolean or an object. |
| `resources.*.mcp.tags` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | |
| `resources.*.default_request_options.headers` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `resources.*.skip` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | A boolean or a list of languages. `node` in the list is read as `typescript`. |
| `resources.*.only` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | A list of languages. |
| `resources.*.terraform` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | A boolean or an object. |
| `resources.*.terraform.name` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |
| `resources.*.terraform.timeouts` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |
| `resources.*.terraform.timeouts.name` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Attribute name; the schema capture defaults it to `timeouts`. It is public surface in Terraform configs. |
| `resources.*.terraform.timeouts.default` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Covers the whole Terraform operation, not each request. |
| `resources.*.terraform.resource` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |
| `resources.*.terraform.data_source` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |
| `resources.*.terraform.data_source.filtering.find_one_by_property_name` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Attribute name, so public surface. |
| `resources.*.terraform.data_source.response_items.collection_property_name` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Attribute name, so public surface. |
| `resources.*.terraform.data_source.response_items.default_max_rows` | honoured | [F29](../02-spec/f29-terraform.md) | 6 |  |
| `resources.*.terraform.data_source.response_items.max_rows_property_name` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Attribute name, so public surface. |
| `resources.*.terraform.unsupported_delete_behavior` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |
| `resources.*.terraform.skip_tests_reason` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |
| `resources.*.terraform.version` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |

---

## Methods: shared and `http` (the default `type`)

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `resources.*.methods.*` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | Either the string shorthand `"get /path"` or an object. The method name is public surface. |
| `resources.*.methods.*.type` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | http (the default), websocket, webhook_unwrap or alias. |
| `resources.*.methods.*.endpoint` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | Required for `http`. |
| `resources.*.methods.*.paginated` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | A boolean or a scheme name. `list_*` methods are matched automatically. |
| `resources.*.methods.*.unwrap_response` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | A string, or `false`. |
| `resources.*.methods.*.positional_params` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | Order is public surface. |
| `resources.*.methods.*.body_param_name` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | |
| `resources.*.methods.*.skip_test_reason` | honoured | [F35](../02-spec/f35-tests-and-mock-server.md) | 1 | A string or a per-language map. |
| `resources.*.methods.*.default_request_options` | honoured | [F12](../02-spec/f12-retries-timeouts-idempotency.md) | 1 | |
| `resources.*.methods.*.default_request_options.timeout` | honoured | [F12](../02-spec/f12-retries-timeouts-idempotency.md) | 1 | Milliseconds or ISO 8601. |
| `resources.*.methods.*.default_request_options.max_retries` | honoured | [F12](../02-spec/f12-retries-timeouts-idempotency.md) | 1 | |
| `resources.*.methods.*.docs.response_property` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `resources.*.methods.*.streaming` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `resources.*.methods.*.streaming.type` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | sse or jsonl. |
| `resources.*.methods.*.streaming.param_discriminator` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | A string, or `null` when the endpoint always streams. |
| `resources.*.methods.*.streaming.params_type_name` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `resources.*.methods.*.streaming.stream_event_model` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `resources.*.methods.*.streaming.method_name` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | The name of the separate streaming method in Python and Go, so public surface. |
| `resources.*.methods.*.streaming.synthesize_event_and_data_properties` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `resources.*.methods.*.streaming.skip` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `resources.*.methods.*.terraform` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |
| `resources.*.methods.*.terraform.method` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | create, read, list, upsert, update, delete or skip. |
| `resources.*.methods.*.terraform.id_path_param` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |
| `resources.*.methods.*.terraform.id_property` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |
| `resources.*.methods.*.terraform.update_behavior` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | put or json_merge_patch. |
| `resources.*.methods.*.terraform.default_timeout` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | |
| `resources.*.methods.*.mcp` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | A boolean or an object. |
| `resources.*.methods.*.mcp.tags` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | |
| `resources.*.methods.*.mcp.tool_name` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | |
| `resources.*.methods.*.mcp.description` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | |
| `resources.*.methods.*.cli` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 | |
| `resources.*.methods.*.cli.enabled` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 | |
| `resources.*.methods.*.cli.filter` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 | A GJSON expression. |
| `resources.*.methods.*.cli.format` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 | |
| `resources.*.methods.*.skip` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | A boolean or a list of languages. |
| `resources.*.methods.*.only` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | |
| `resources.*.methods.*.deprecated` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | A string or a per-language map. |
| `resources.*.methods.*.document` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |

---

## Methods: `type: webhook_unwrap`

Source: https://www.stainless.com/docs/sdks/configure/webhooks/ (retrieved 2026-10-28).

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `resources.*.methods.*.event_types` | honoured | [F17](../02-spec/f17-webhooks.md) | 1 | |
| `resources.*.methods.*.webhook_key_opt` | honoured | [F17](../02-spec/f17-webhooks.md) | 1 | A string, an object, or `null`. Leaving it out produces the unverified variant. Verification is free ([P10](../01-principles/principles.md)). |
| `resources.*.methods.*.webhook_key_opt.name` | honoured | [F17](../02-spec/f17-webhooks.md) | 1 | |
| `resources.*.methods.*.webhook_key_opt.encoding` | honoured | [F17](../02-spec/f17-webhooks.md) | 1 | base64 or utf-8. |
| `resources.*.methods.*.discriminator` | honoured | [F17](../02-spec/f17-webhooks.md) | 1 | |
| `resources.*.methods.*.description` | honoured | [F17](../02-spec/f17-webhooks.md) | 1 | |
| `resources.*.methods.*.summary` | honoured | [F17](../02-spec/f17-webhooks.md) | 1 | |

---

## Methods: `type: websocket`

Experimental in Stainless, for TypeScript and Python only. Source:
https://www.stainless.com/docs/sdks/configure/websockets/ (retrieved 2026-10-28).

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `resources.*.methods.*.path` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `resources.*.methods.*.client_event_schema_uri` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `resources.*.methods.*.server_event_schema_uri` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `resources.*.methods.*.query_params_schema_uri` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `resources.*.methods.*.event_name_separator` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |

---

## Methods: `type: alias`

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `resources.*.methods.*.to` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | The name of another method in the same resource. Aliases are often kept for backwards compatibility, so dropping one is a breaking change. |

---

## Models

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `resources.*.models.*` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | Either a schema string (`#/components/schemas/X` or `X`) or an object. The model name is public surface. |
| `resources.*.models.*.type` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | model or alias. |
| `resources.*.models.*.openapi_uri` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | A ref, a bare name, or a JSONPath or JMESPath query. |
| `resources.*.models.*.deduplicate` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `resources.*.models.*.force_generation` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `resources.*.models.*.force_params_generation` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `resources.*.models.*.param_model` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | `$resource.$model`. |
| `resources.*.models.*.skip` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `resources.*.models.*.only` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `resources.*.models.*.deprecated` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `resources.*.models.*.to` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | For `type: alias`, in the form `resource.model`. |
