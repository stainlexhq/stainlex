---
title: Config reference — resources, methods and models
sources:
  - https://www.stainless.com/docs/reference/config/
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/configure/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/docs/sdks/configure/webhooks/
  - https://www.stainless.com/docs/sdks/configure/websockets/
  - https://www.stainless.com/docs/sdks/configure/migrate-endpoints/
retrieved: 2026-10-28
---

# Config reference — resources, methods and models

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This sub-page of the [config reference](config-reference.md) covers
`resources.*`: resources, the four method variants and the two model variants.

**Sources**, all retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [R] | https://www.stainless.com/docs/reference/config/ |
| [S] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json |
| [ST] | https://www.stainless.com/docs/sdks/configure/streaming/ |
| [WH] | https://www.stainless.com/docs/sdks/configure/webhooks/ |
| [WS] | https://www.stainless.com/docs/sdks/configure/websockets/ |

**Conventions**

- `resources.*` also covers the reserved resources `$client` (methods sit on the client) and `$shared` (models
  only; methods are not allowed).
- Sub-resources nest the same shape recursively under `resources.*.subresources.*`.
- Language lists for `skip` and `only` use these values: `node`, `typescript`, `python`, `go`, `java`,
  `kotlin`, `ruby`, `terraform`, `cli`, `php`, `csharp`, `sql`, `http`, `openapi`.
- Every row is backed by [R] unless it names another source.

## Resource — `resources.*`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `resources.*.models` | map name → string or Model | no | — | Named types in this resource. The value is a schema ref or a Model object. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.methods` | map name → string or Method | no | — | Methods in this resource. The value is the shorthand `verb /path` or a Method object. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.subresources` | map name → Resource | no | — | Nested namespaces, giving calls like `client.cards.transactions.retrieve()`. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.description` | string | no | — | Docstring for the resource. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.custom` | boolean | no | — | `true` swaps the generated resource for hand-written code kept in the repo. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.standalone_api` | boolean | no | — | `true` drops the names of this resource and its parents from generated type names. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.use_namespace_in_type_names` | boolean | no | language default | Forces resource-name prefixes on params and unnamed response types (`true`) or drops ancestor prefixes (`false`). By default Go prefixes and TypeScript does not. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.deprecated` | string or map language → string | no | — | Deprecation message for the resource. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.document` | boolean | no | — | `false` suppresses code-snippet documentation for the resource. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `resources.*.default_request_options.headers` | map | no | — | Headers sent on every request in this resource. | [F10](../02-spec/f10-client-and-environments.md) |
| `resources.*.skip` | boolean or language[] | no | — | Skips generation for the resource, everywhere or per language. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.only` | language[] | no | — | Generates the resource only for these languages. If both `skip` and `only` are set, `skip` wins and `Unsupported/SkipAndOnly` is raised. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.mcp` | boolean or object | no | — | Whether MCP tools are generated for the resource. | [F31](../02-spec/f31-mcp-server.md) |
| `resources.*.mcp.tags` | string[] | no | — | Tags end users can filter tools by. | [F31](../02-spec/f31-mcp-server.md) |
| `resources.*.terraform` | boolean or object | no | — | Opts the resource into the Terraform provider and configures it. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.name` | string | no | — | Terraform resource name; it is prefixed with the organisation name. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.timeouts` | boolean or object | no | — | Adds a timeouts attribute to the resource. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.timeouts.name` | string | no | `timeouts` [S] | Name of the timeouts attribute. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.timeouts.default` | ms or ISO 8601 | no | — | Default timeout for the whole Terraform operation, not for each request. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.resource` | boolean | no | — | Whether to generate the Terraform resource. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.data_source` | boolean or object | no | — | Whether to generate data sources, and how. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.data_source.filtering.find_one_by_property_name` | string | no | `find_one_by` [S] | Name of the filter attribute on singular data sources. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.data_source.response_items.collection_property_name` | string | no | `items` [S] | Name of the results attribute on list data sources. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.data_source.response_items.default_max_rows` | number | no | `1000` [S] | Default maximum number of rows fetched. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.data_source.response_items.max_rows_property_name` | string | no | `max_items` [S] | Name of the max-rows attribute. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.unsupported_delete_behavior` | `warning` or `no_warning` | no | — | What happens on delete when there is no delete endpoint: nothing either way, with or without a warning. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.skip_tests_reason` | string | no | — | Skips the provider tests and records the reason. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.terraform.version` | integer | no | — | Schema version used for state migrations. Resources only. | [F29](../02-spec/f29-terraform.md) |

## Method — `resources.*.methods.*` (shared by every variant)

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `resources.*.methods.*.type` | `http`, `webhook_unwrap`, `websocket` or `alias` | no | `http` [S] | Selects the method variant. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.methods.*.skip` | boolean or language[] | no | — | Skips the method, everywhere or per language. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.methods.*.only` | language[] | no | — | Generates the method only for these languages. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.methods.*.deprecated` | string or map language → string | no | — | Deprecation message. In the map form, `default` covers languages not listed. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.methods.*.document` | boolean | no | — | `false` suppresses snippet documentation. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |

## HTTP method (`type: http`)

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `resources.*.methods.*.endpoint` | `verb /path` | yes | — | The endpoint the method calls. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.methods.*.paginated` | boolean or scheme name | no | inferred | Marks the method as paginated, optionally naming the scheme to match. Methods named `list_*` are matched automatically. | [F13](../02-spec/f13-pagination.md) |
| `resources.*.methods.*.unwrap_response` | string or `false` | no | — | Response property to return directly instead of the envelope. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.methods.*.positional_params` | string[] | no | last path param | Params generated as positional arguments, in this order. All others become named. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.methods.*.body_param_name` | string | no | — | Name of the argument holding the request body. Required when the body is not an object. | [F6](../02-spec/f06-resources-and-methods.md) |
| `resources.*.methods.*.skip_test_reason` | string or map language → string | no | — | Skips the generated test, everywhere or per language, with a reason. | [F35](../02-spec/f35-tests-and-mock-server.md) |
| `resources.*.methods.*.default_request_options.timeout` | ms, ISO 8601 or null | no | client default | Per-method timeout. | [F12](../02-spec/f12-retries-timeouts-idempotency.md) |
| `resources.*.methods.*.default_request_options.max_retries` | number | no | client default | Per-method retry count. | [F12](../02-spec/f12-retries-timeouts-idempotency.md) |
| `resources.*.methods.*.docs.response_property` | string or `false` | no | — | Response property referenced in snippets. `false` logs the whole response. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `resources.*.methods.*.streaming` | object | no | — | Makes the method an SSE or JSONL stream. Stainless sold SSE as a paid feature [ST]. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.streaming.type` | `sse` or `jsonl` | no | inferred, else `sse` | Streaming protocol. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.streaming.param_discriminator` | string or null | yes | — | Request param that switches streaming on. `null` means the endpoint always streams. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.streaming.params_type_name` | string | no | inferred | Base name for the `…NonStreaming` and `…Streaming` param types. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.streaming.method_name` | string or `{go, ruby}` | no | — | Name of the separate streaming method in languages that have one. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.streaming.stream_event_model` | `$resource.$model` | no | response schema | Model for each event. It must be defined in the same resource. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.streaming.synthesize_event_and_data_properties` | boolean | no | — | Exposes the whole SSE event (event and data) as the event model. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.streaming.skip` | language[] | no | — | Languages that get no streaming support for this method. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.terraform.method` | `create`, `read`, `list`, `upsert`, `update`, `delete` or `skip` | no | inferred | The CRUD role of the endpoint in the Terraform resource. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.methods.*.terraform.id_path_param` | string | no | — | Path param that carries the resource ID. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.methods.*.terraform.id_property` | string | no | — | Property, in the path, body or response, that holds the resource ID. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.methods.*.terraform.update_behavior` | `put` or `json_merge_patch` | no | merge-patch for PATCH, put otherwise | How update bodies are encoded. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.methods.*.terraform.default_timeout` | ms or ISO 8601 | no | — | Timeout for the whole operation. | [F29](../02-spec/f29-terraform.md) |
| `resources.*.methods.*.mcp` | boolean or object | no | — | Whether an MCP tool is generated for the endpoint. | [F31](../02-spec/f31-mcp-server.md) |
| `resources.*.methods.*.mcp.tags` | string[] | no | — | Filter tags. | [F31](../02-spec/f31-mcp-server.md) |
| `resources.*.methods.*.mcp.tool_name` | string | no | — | Overrides the tool name. | [F31](../02-spec/f31-mcp-server.md) |
| `resources.*.methods.*.mcp.description` | string | no | — | Overrides the tool description. | [F31](../02-spec/f31-mcp-server.md) |
| `resources.*.methods.*.cli.enabled` | boolean | no | `true` [S] | Whether the method becomes a CLI command. | [F30](../02-spec/f30-cli-target.md) |
| `resources.*.methods.*.cli.filter` | GJSON string | no | — | Default response filter. `--filter` overrides it. | [F30](../02-spec/f30-cli-target.md) |
| `resources.*.methods.*.cli.format` | `auto`, `explore`, `json`, `pretty`, `raw` or `yaml` | no | target default | Default output format. `--format` overrides it. | [F30](../02-spec/f30-cli-target.md) |

## Webhook unwrap method (`type: webhook_unwrap`)

Generates a method that parses a webhook payload into a typed union and can verify Standard Webhooks
HMAC-SHA256 signatures. The spec must have a top-level `webhooks` section. Stainless sold this as a paid
feature [WH].

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `resources.*.methods.*.event_types` | map event name → operation | no | all webhook operations | Event names mapped to operations in the spec's `webhooks` section. | [F17](../02-spec/f17-webhooks.md) |
| `resources.*.methods.*.webhook_key_opt` | string, object or null | no | — | The client option that holds the signing key. `null` generates a method that does not verify. | [F17](../02-spec/f17-webhooks.md) |
| `resources.*.methods.*.webhook_key_opt.name` | string | yes, in this form | — | Name of the client option. | [F17](../02-spec/f17-webhooks.md) |
| `resources.*.methods.*.webhook_key_opt.encoding` | `base64` or `utf-8` | no | `base64` [S] | Encoding of the signing key. | [F17](../02-spec/f17-webhooks.md) |
| `resources.*.methods.*.discriminator` | string or OpenAPI discriminator | no | — | Field that distinguishes payload types. | [F17](../02-spec/f17-webhooks.md) |
| `resources.*.methods.*.description` | string | no | — | Docstring. Also used by the `websocket` variant. | [F17](../02-spec/f17-webhooks.md) |
| `resources.*.methods.*.summary` | string | no | — | Short summary. Also used by the `websocket` variant. | [F17](../02-spec/f17-webhooks.md) |

## WebSocket method (`type: websocket`)

Experimental, and supported only in TypeScript and Python [R]. Only one WebSocket method is allowed per
resource [WS].

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `resources.*.methods.*.path` | string | yes | — | The WebSocket path. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.client_event_schema_uri` | schema ref | yes | — | Union of events the client sends. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.server_event_schema_uri` | schema ref | yes | — | Union of events the server sends. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.query_params_schema_uri` | schema ref | no | — | Schema for the connection query params. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `resources.*.methods.*.event_name_separator` | string | no | — | Splits event names into nested Python helper methods. | [F14](../02-spec/f14-streaming-and-websockets.md) |

## Alias method (`type: alias`)

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `resources.*.methods.*.to` | method name | yes | — | The HTTP method in the same resource that this alias points to. Used for renames and endpoint version migrations. | [F6](../02-spec/f06-resources-and-methods.md) |

## Model — `resources.*.models.*`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `resources.*.models.*.type` | `model` or `alias` | no | `model` [S] | Selects the model variant. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.models.*.openapi_uri` | ref, bare name, JMESPath or JSONPath-plus | yes | — | The schema this model names. Every reference to it shares one type. A query must match exactly one schema. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.models.*.deduplicate` | string[] | no | — | Schemas that are not refs but are equal or close enough, rendered as references to this model. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.models.*.force_generation` | boolean | no | — | Generates the model even if no endpoint uses it. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.models.*.force_params_generation` | boolean | no | — | Generates the param class even if no endpoint uses it. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.models.*.param_model` | `$resource.$model` | no | — | The param version of this response model, with conversion helpers between them. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.models.*.to` | `$resource.$model` | yes, alias form | — | Target of a model alias, which may be in another resource. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.models.*.deprecated` | string or map | no | — | Deprecation message. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.models.*.skip` | boolean or language[] | no | — | Skips the model. | [F7](../02-spec/f07-models-and-naming.md) |
| `resources.*.models.*.only` | language[] | no | — | Generates the model only for these languages. | [F7](../02-spec/f07-models-and-naming.md) |

## Notes

- **Models in the spec.** Models and methods can also be declared in the spec with `x-stainless-model` and
  `x-stainless-method`. Config wins when both are set. See [OpenAPI extensions](openapi-extensions.md).
- **Java and Kotlin.** Alias models are not supported (`Java/UnsupportedAliasModel`). See the
  [diagnostics catalogue](diagnostics-catalogue.md).
- **Unconfirmed keys.** A method-level `cli.error_format` is mentioned in the description of
  `targets.cli.default_error_format` but is not defined. It is UNCONFIRMED.

## Research of 2026-11-02 (Task 25)

These findings come from the live [R] and from public generated SDKs. They were retrieved 2026-11-02;
the raw notes are in [raw evidence 09](../99-method/raw/09-m1b-research.md), and the TypeScript shapes in
[TypeScript output observed](typescript-output-observed.md).

- **What makes a model, and the role of `deduplicate`.** Declaring a model covers only references that are
  referentially equal to its schema, which in practice means `$ref`s to it. An equal copy that is not a
  `$ref` becomes the model only when it is listed in `deduplicate`. Without a model, the extensions page
  says a schema is inlined wherever it is used.
- **`standalone_api` in TypeScript.**
  - Isaacus sets `standalone_api: true` on `classifications.universal`. Its TypeScript SDK still writes
    `UniversalCreateParams`: the resource's own name stays, and the ancestor is dropped, as TypeScript
    does by default.
  - [R]'s sentence says the flag drops every prefix. Its Go example seems to show the opposite (true
    gives `ExternalCustomerListParams`). This is not resolved.
  - **UNCONFIRMED:** any effect of the flag on TypeScript names.
- **`use_namespace_in_type_names`.** When the key is absent, TypeScript does not prefix ancestors' names.
  Go always does.
- **`openapi_uri` queries.** JMESPath and JSONPath-plus are both valid, and a query must match exactly
  one schema. How a JMESPath value is told apart from a JSONPath-plus value is UNCONFIRMED.
- **`force_params_generation` and `param_model`.** What these keys mean is confirmed. Their TypeScript
  output was not found in any public SDK, so it is UNCONFIRMED.
  - Paired `X` and `XParam` types are common in TypeScript SDKs, but the key that produces them is
    unknown.
- **Links to a model declared under a sub-resource.** The cited forms are `<resource>.<model>` and
  `$resource.$model`. Spelling a link to a sub-resource model as `<resource>.<subresource>.<model>`,
  in an alias's `to`, a `param_model` or an `x-stainless-model` path, is UNCONFIRMED (stainlex
  accepts it, M1b task 31).
- **`custom: true`.** The resource's generated code is replaced by hand-written code supplied through the
  `customer_code` key.
- **`skip` and `only`.** One rule is documented: when both are set, `skip` is respected, and
  `Unsupported/SkipAndOnly` [W] is raised. The diagnostic names no scope. Resources, methods and models
  describe `skip` and `only` with the same wording, and no source gives a different rule for any of them.
- **`paginated` and plain `list`.** The pagination guide names only the `list_` prefix as matched
  automatically. [R] says an omitted `paginated` is decided by matching the configured pages.
  - Real configs set `paginated: false` on methods named plain `list`, for example
    `lightsparkdev-grid-api` and `OneBusAway-sdk-config`. That is evidence that plain `list` is matched
    too.
