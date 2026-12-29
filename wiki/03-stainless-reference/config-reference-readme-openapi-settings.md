---
title: Config reference — readme, settings and openapi
sources:
  - https://www.stainless.com/docs/reference/config/
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/configure/readme/
  - https://www.stainless.com/docs/openapi/transforms/reference/
  - https://www.stainless.com/docs/docs-integrations/
  - https://www.stainless.com/docs/reference/editions/
retrieved: 2026-10-28
---

# Config reference — `readme`, `settings` and `openapi`

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page is a sub-page of the [config reference](config-reference.md)
and covers three sections of the config: README examples, SDK-wide settings, and OpenAPI transforms and code
samples.

**Sources.** All were retrieved on 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [R] | https://www.stainless.com/docs/reference/config/ |
| [S] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json |
| [RM] | https://www.stainless.com/docs/sdks/configure/readme/ |
| [T] | https://www.stainless.com/docs/openapi/transforms/reference/ |
| [DI] | https://www.stainless.com/docs/docs-integrations/ |
| [E] | https://www.stainless.com/docs/reference/editions/ |

Rows cite [R] unless they say otherwise.

## `readme`

Example slots:

- `default`: every other slot inherits from it, and it must have a response body.
- `headline`: the first snippet a reader sees.
- `pagination`: required whenever pagination is configured [RM].

Every slot is a ReadmeExampleMethod with the keys `type: request`, `endpoint`, `params`, `response_property`
and `assign_to`.

Per-language overrides sit under `readme.example_requests.<language>`, where `<language>` is one of
`typescript`, `python`, `go`, `java`, `kotlin`, `ruby`, `php`, `csharp`, `terraform`, `cli` or `sql`. Each
override takes the same slots. Python also has an extra `raw_streaming_response` slot.

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `readme.example_requests` | object | yes [S] | — | The README example requests. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.default` | ReadmeExampleMethod | yes | — | Base example that every other slot inherits. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.headline` | ReadmeExampleMethod | yes | — | The first and most important example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.errors` | ReadmeExampleMethod | no | `default` | Error-handling example. The request itself must be well formed. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.errors.example_properties` | map | no | — | Response properties shown in the error example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.retries` | ReadmeExampleMethod | no | `default` | Retries example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.nested_params` | ReadmeExampleMethod | no | `default` | Nested-object params example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.http_agent` | ReadmeExampleMethod | no | `default` | Custom HTTP agent example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.raw_response` | ReadmeExampleMethod | no | `default` | Raw-response example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.timeouts` | ReadmeExampleMethod | no | `default` | Timeouts example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.default_headers` | ReadmeExampleMethod | no | `default` | Default-headers example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.pagination` | ReadmeExampleMethod | if paginated | — | Pagination example. It must use a paginated method. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.streaming` | ReadmeExampleMethod | if streaming | — | Streaming example. It must use a streaming method. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.file_uploads` | ReadmeExampleMethod plus file keys | no | — | File-upload example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.file_uploads.file_param` | string | yes, in this form | — | The request parameter that holds the file. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.file_uploads.file_path` | string | no | `my/file.txt` [S] | Path of the file the example uploads. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.python.raw_streaming_response` | ReadmeExampleMethod | no | — | Python-only example of a raw streaming response. | [F22](../02-spec/f22-python.md) |
| `readme.example_requests.python.raw_streaming_response.type` | `request` | yes | — | Example kind. UNCONFIRMED (shape inferred from the generic example, raw/01-config-schema.md:115; no capture shows these keys under the Python override). | [F22](../02-spec/f22-python.md) |
| `readme.example_requests.python.raw_streaming_response.endpoint` | `verb /path` | yes | — | Endpoint the example calls. UNCONFIRMED (shape inferred from the generic example, raw/01-config-schema.md:115; no capture shows these keys under the Python override). | [F22](../02-spec/f22-python.md) |
| `readme.example_requests.python.raw_streaming_response.params` | map | yes | — | Query, body and path parameters for the example. UNCONFIRMED (shape inferred from the generic example, raw/01-config-schema.md:115; no capture shows these keys under the Python override). | [F22](../02-spec/f22-python.md) |
| `readme.example_requests.python.raw_streaming_response.assign_to` | string | no | — | Name of the variable the result is assigned to. UNCONFIRMED (shape inferred from the generic example, raw/01-config-schema.md:115; no capture shows these keys under the Python override). | [F22](../02-spec/f22-python.md) |
| `readme.example_requests.python.raw_streaming_response.response_property` | string | no | — | Response property the example logs. UNCONFIRMED (shape inferred from the generic example, raw/01-config-schema.md:115; no capture shows these keys under the Python override). | [F22](../02-spec/f22-python.md) |
| `readme.example_requests.*.type` | `request` | yes | — | Example kind. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.*.endpoint` | `verb /path` | yes | — | Endpoint the example calls. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.*.params` | map | yes | — | Query, body and path parameters for the example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.*.response_property` | string | no | — | Response property the example logs. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_requests.*.assign_to` | string | no | — | Name of the variable the result is assigned to. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_types.object` | `{type: model, model, property}` | no | — | Model used to show how an object is built and read. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_types.nullable` | same | no | — | Model used to show a nullable field. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_types.enum` | `{type: model, model, option}` | no | — | Model and enum member used in the enum example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_types.union` | `{type: model, model, property}` | no | — | Model used in the union example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_types.intersection` | `{type: model, model, property}` | no | — | Model used in the intersection example. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_types.*.model` | dotted path | yes | — | Model to use, for example `cards.transactions.transaction`. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_types.*.property` | string | yes (object form) | — | Property to show. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.example_types.*.option` | string | yes (enum form) | — | Enum member to show. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `readme.include_stainless_attribution` | boolean | no | `true` [S] | Adds a "powered by Stainless" line. Stainless charged for setting this to `false`. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |

## `settings`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `settings.license` | `Apache-2.0`, `MIT` or `{name, contents, extension}` | no | `Apache-2.0` [S] | Licence for every SDK. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `settings.license.name` | SPDX id | yes, in this form | — | Name of a custom licence. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `settings.license.contents` | string | yes, in this form | — | Text of a custom licence. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `settings.license.extension` | string | no | — | File extension of the generated LICENSE file. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `settings.per_endpoint_security` | boolean | no | `true` from edition `2026-01-30` | Sends only the schemes that the operation's own `security` allows. | [F11](../02-spec/f11-authentication.md) |
| `settings.file_header` | string | no | — | Comment placed at the top of every generated file, before Stainless's own "generated" line. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `settings.mock_server` | `steady` | no | `steady` [S] | Mock server the generated tests run against. | [F35](../02-spec/f35-tests-and-mock-server.md) |
| `settings.disable_mock_tests` | boolean | no | mock tests off by default | `true` reports every generated test that calls the mock server as skipped. | [F35](../02-spec/f35-tests-and-mock-server.md) |
| `settings.disable_tests` | boolean | no | — | **Deprecated** [S]. Renamed to `disable_mock_tests`; found only in the schema. | [F35](../02-spec/f35-tests-and-mock-server.md) |
| `settings.unwrap_response_fields` | string[] | no | — | Response envelope fields, such as `data`, that are unwrapped automatically. | [F6](../02-spec/f06-resources-and-methods.md) |
| `settings.unwrap_multiproperty_response_fields` | boolean | no | — | Unwraps envelopes even when they have more than one property. | [F6](../02-spec/f06-resources-and-methods.md) |
| `settings.positional_params` | `false` only | no | — | `false` makes every parameter a named argument, SDK-wide. | [F6](../02-spec/f06-resources-and-methods.md) |
| `settings.require_websocket_dependencies` | boolean | no | — | Lists WebSocket dependencies as required rather than optional. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `settings.suggest_all_potential_models` | boolean | no | — | Raises `Model/Recommended` for every schema that could become a model, not only repeated ones. | [F7](../02-spec/f07-models-and-naming.md) |
| `settings.python.license_classifier` | string | no | — | Licence classifier written into the PyPI metadata. | [F22](../02-spec/f22-python.md) |
| `settings.normalizer` | `v1` | no | v2 from edition `2026-05-06` | Restores the V1 spec normaliser. Documented only in [E]; the exact type is UNCONFIRMED. | [F7](../02-spec/f07-models-and-naming.md) |

## `openapi`

The transform commands are `update`, `append`, `merge`, `remove`, `copy` and `move`. They run in order before
generation and fail loudly. Targets are JSONPath-Plus queries, and an array target can mix in
`{matches_schema, ignore}` entries that select every schema deep-equal to a template [T].

`openapi.transformations` is the old name. [R] treats it as interchangeable with `openapi.transforms`; [S]
marks it deprecated.

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `openapi.transforms[].command` | command name | yes | — | Transform to apply. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.transforms[].reason` | string | yes | — | Why the transform exists. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.transforms[].args.target` | JSONPath, or array of JSONPaths and `matches_schema` entries | yes (update, append, merge, remove) | — | Nodes the transform acts on. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.transforms[].args.target[].matches_schema` | JSONPath | yes, in this form | — | Template schema; every deep-equal schema is matched. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.transforms[].args.target[].ignore` | path or path[] | no | — | Paths left out of the match, such as the template itself. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.transforms[].args.value` | any | yes (update, append, merge) | — | Value to set, append or deep-merge. `append` fails if the property already exists. `update` fails if the path is missing. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.transforms[].args.template` | boolean | no | — | `update` only: enables `{{value}}` substitution inside strings. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.transforms[].args.keys` | string[] | no | whole node | `remove` only: keys to delete from the target. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.transforms[].args.from` | JSONPath matching one node | yes (copy, move) | — | Source node. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.transforms[].args.to` | JSONPath (copy also accepts an array) | yes (copy, move) | — | Destination. Its parent must exist. A move within the same parent is a rename. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.transformations` | as `transforms` | no | — | **Deprecated** alias of `openapi.transforms`. | [F5](../02-spec/f05-openapi-transforms.md) |
| `openapi.code_samples` | provider name or map of provider flags | no | — | Writes SDK snippets into the output spec [DI]. | [F36](../02-spec/f36-code-samples.md) |
| `openapi.code_samples.readme` | boolean | no | — | Writes `x-readme.samples-languages`. | [F36](../02-spec/f36-code-samples.md) |
| `openapi.code_samples.x-codeSamples` | boolean | no | — | Writes `x-codeSamples`. | [F36](../02-spec/f36-code-samples.md) |
| `openapi.code_samples.redocly` | boolean | no | — | Alias for `x-codeSamples`. | [F36](../02-spec/f36-code-samples.md) |
| `openapi.code_samples.mintlify` | boolean | no | — | Alias for `x-codeSamples`. | [F36](../02-spec/f36-code-samples.md) |
| `openapi.code_samples.bump.sh` | boolean | no | — | Alias for `x-codeSamples`. | [F36](../02-spec/f36-code-samples.md) |
| `openapi.code_samples.gitbook` | boolean | no | — | Alias for `x-codeSamples`. | [F36](../02-spec/f36-code-samples.md) |
| `openapi.code_samples.stainless` | boolean | no | — | Writes `x-stainless-snippets`. | [F36](../02-spec/f36-code-samples.md) |
| `openapi.code_sample_languages` | map language → boolean | no | every configured target on; `curl` and `powershell` off | Languages included in the code samples. | [F36](../02-spec/f36-code-samples.md) |
