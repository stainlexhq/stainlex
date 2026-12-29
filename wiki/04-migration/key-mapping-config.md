---
title: Key mapping — config top level and global sections
sources:
  - https://www.stainless.com/docs/reference/config/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/configure/client/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/configure/pagination/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/configure/streaming/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/configure/readme/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/openapi/transforms/reference/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/reference/editions/ (retrieved 2026-10-28)
  - ../99-method/raw/01-config-schema.md
---

# Key mapping — config top level and global sections

Stainlex is an open-source SDK generator with the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page maps every documented top-level `stainless.yml` key, and
every key under the global sections, to the stainlex feature that owns it. It does not cover `resources`
or `targets`, which have their own pages. The legend, status values and diagnostic codes are on the
[key mapping hub](key-mapping.md).

**Source for every row:** the Stainless config reference, https://www.stainless.com/docs/reference/config/,
retrieved 2026-10-28, as inventoried in [raw 01](../99-method/raw/01-config-schema.md). Rows that rely on
a different source say so in their notes. Archive copies are at
`https://web.archive.org/web/2026*/<url>`.

---

## Top-level keys

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `edition` | honoured | [F3](../02-spec/f03-editions.md) | 1 | Missing means the oldest edition (`2025-10-08`). Unknown values raise `Config/UnknownEdition`. Does not cascade to targets. |
| `organization` | honoured | [F2](../02-spec/f02-config-file.md) | 1 | Required. |
| `targets` | honoured | [F20](../02-spec/f20-target-contract.md) | 1 | Per-target rows are on [targets](key-mapping-targets.md). |
| `environments` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `resources` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | Rows are on [resources](key-mapping-resources.md). |
| `readme` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `settings` | honoured | [F2](../02-spec/f02-config-file.md) | 1 | Container. Each setting has its own owner below. |
| `query_settings` | honoured | [F19](../02-spec/f19-serialisation-and-presence.md) | 1 | |
| `multipart_settings` | honoured | [F19](../02-spec/f19-serialisation-and-presence.md) | 1 | |
| `security` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | Overrides the spec's top-level `security`. |
| `security_schemes` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | Overrides `components.securitySchemes`. |
| `client_settings` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `pagination` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | A single scheme or an array. Both forms are accepted. |
| `unspecified_endpoints` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | Listed endpoints raise `Endpoint/IsIgnored`. An endpoint listed here and in `resources` raises `Endpoint/BothSpecifiedAndUnspecified`. |
| `codeflow` | honoured | [F38](../02-spec/f38-versioning-and-release.md) | 2 | |
| `custom_casings` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `openapi` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | |
| `streaming` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `constants` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | TypeScript and Python only, per the reference. |
| `diagnostics` | honoured | [F4](../02-spec/f04-diagnostics.md) | 1 | |
| `prefer_title_over_refnames` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | Opt-out for edition `2026-02-23`. Documented only on the editions page, which places it at the top level ([raw 07](../99-method/raw/07-reference-research.md) resolves the placement question left open in raw 01). |
| `settings.prefer_title_over_refnames` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | Accepted second placement. Earlier Stainless pages never said which section held this key, so a customer may have put it under `settings`. It is read with the same meaning as the top-level key and reported with `Migration/AmbiguousPlacement` (Note); if both placements are present, the top-level value wins. Ignoring it would silently rename union variants for that customer's users ([P2](../01-principles/principles.md)). |

---

## `organization`

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `organization.name` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | Lowercase. It is also the default client name, so it is part of the public surface. |
| `organization.docs` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | README links. |
| `organization.contact` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `organization.security_contact` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | Defaults to `contact`. Written into `SECURITY.md`. |
| `organization.security_policy_url` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `organization.security_policy_terms` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `organization.github_org` | honoured | [F37](../02-spec/f37-custom-code-preservation.md) | 2 | Default owner for production repos: `resolveProductionRepo` files a bare `production_repo` under it for every reader (the SDK model's Python docstring links and Go module path, `build --integrate`, adoption, release); a `production_repo` naming its org wins; alone it derives no repo (M18 task 1374; bare and alone UNCONFIRMED). |
| `organization.upload_spec` | honoured (local) | [F35](../02-spec/f35-tests-and-mock-server.md) | 1 | In Stainless it published the spec to Stainless storage, so that CI mock tests could fetch it. In stainlex, the (transformed) spec is copied into the SDK repo for the local mock server whatever the value (TS-12, 2026-11-07); nothing is uploaded. Raises `Migration/HostedServiceKey`. |

---

## `environments`

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `environments.*` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | Name to base URL. The first entry is the default, so order is significant and is preserved. |

---

## `client_settings`

Source: https://www.stainless.com/docs/sdks/configure/client/ (retrieved 2026-10-28), plus the config
reference.

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `client_settings.opts` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `client_settings.opts.*.type` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | boolean, number, string or integer. |
| `client_settings.opts.*.description` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `client_settings.opts.*.example` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `client_settings.opts.*.default` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `client_settings.opts.*.nullable` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `client_settings.opts.*.read_env` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | The environment-variable name is public surface. It is kept byte-for-byte. |
| `client_settings.opts.*.auth` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | |
| `client_settings.opts.*.auth.security_scheme` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | |
| `client_settings.opts.*.auth.role` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | value, username, password, client_id or client_secret. OAuth client credentials are free ([P10](../01-principles/principles.md)). |
| `client_settings.opts.*.server_variable` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | Fills a `{var}` in an environment URL. |
| `client_settings.opts.*.send_in_header` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `client_settings.opts.*.send_as_query_param` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `client_settings.opts.*.send_as_body_param` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `client_settings.opts.*.send_as_path_param` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `client_settings.opts.*.required_in_tests` | honoured | [F35](../02-spec/f35-tests-and-mock-server.md) | 1 | |
| `client_settings.default_client_name` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | Public surface. |
| `client_settings.default_client_example_name` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | Variable name used in examples. |
| `client_settings.default_env_prefix` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | Drives `<PREFIX>_BASE_URL` and `<PREFIX>_LOG`, both of which are public surface. |
| `client_settings.idempotency` | honoured | [F12](../02-spec/f12-retries-timeouts-idempotency.md) | 1 | |
| `client_settings.idempotency.header` | honoured | [F12](../02-spec/f12-retries-timeouts-idempotency.md) | 1 | The value format `stainless-retry-{uuid}` is kept, not renamed ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)). |
| `client_settings.omit_stainless_headers` | honoured | [F18](../02-spec/f18-escape-hatches.md) | 1 | The `X-Stainless-*` request headers are kept under that name by default, because servers may depend on them. |
| `client_settings.default_headers` | honoured | [F10](../02-spec/f10-client-and-environments.md) | 1 | |
| `client_settings.default_timeout` | honoured | [F12](../02-spec/f12-retries-timeouts-idempotency.md) | 1 | Milliseconds or ISO 8601. Default 60 s. |
| `client_settings.default_retries` | honoured | [F12](../02-spec/f12-retries-timeouts-idempotency.md) | 1 | |
| `client_settings.default_retries.max_retries` | honoured | [F12](../02-spec/f12-retries-timeouts-idempotency.md) | 1 | Default 2. |
| `client_settings.default_retries.initial_delay_seconds` | honoured | [F12](../02-spec/f12-retries-timeouts-idempotency.md) | 1 | Default 0.5. |
| `client_settings.default_retries.max_delay_seconds` | honoured | [F12](../02-spec/f12-retries-timeouts-idempotency.md) | 1 | Default 8. |
| `client_settings.response_headers` | honoured | [F18](../02-spec/f18-escape-hatches.md) | 1 | **UNCONFIRMED** purpose: the reference gives no description. Accepted; the owner must establish its effect from reference SDKs before phase 1 closes. |
| `client_settings.python.default_http_limits` | honoured | [F22](../02-spec/f22-python.md) | 2 | |
| `client_settings.python.default_http_limits.max_connections` | honoured | [F22](../02-spec/f22-python.md) | 2 | |
| `client_settings.python.default_http_limits.max_keepalive_connections` | honoured | [F22](../02-spec/f22-python.md) | 2 | |
| `client_settings.python.default_http_limits.keepalive_expiry` | honoured | [F22](../02-spec/f22-python.md) | 2 | |

---

## `security` and `security_schemes`

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `security[]` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | Each entry is `{scheme: [scopes]}`. |
| `security_schemes.*` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | OpenAPI-shaped: http bearer, basic or digest; apiKey with `in` and `name`; oauth2 `flows`. |
| `security_schemes.*.type` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | http, apiKey or oauth2. |
| `security_schemes.*.description` | honoured | [F11](../02-spec/f11-authentication.md) | 1 |  |
| `security_schemes.*.scheme` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | bearer, basic or digest. Digest is skipped on targets that lack it, with Stainless's `Security/DigestAuthNotSupported`. |
| `security_schemes.*.bearerFormat` | honoured | [F11](../02-spec/f11-authentication.md) | 1 |  |
| `security_schemes.*.in` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | header or query, for apiKey. |
| `security_schemes.*.name` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | The header or query name, which is public surface on the wire. |
| `security_schemes.*.flows` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | oauth2 only. The client-credentials flow is run by the SDK; Stainless sold OAuth as paid, and it is free here ([P10](../01-principles/principles.md)). |
| `security_schemes.*.flows.*.authorizationUrl` | honoured | [F11](../02-spec/f11-authentication.md) | 1 |  |
| `security_schemes.*.flows.*.tokenUrl` | honoured | [F11](../02-spec/f11-authentication.md) | 1 |  |
| `security_schemes.*.flows.*.refreshUrl` | honoured | [F11](../02-spec/f11-authentication.md) | 1 |  |
| `security_schemes.*.flows.*.scopes` | honoured | [F11](../02-spec/f11-authentication.md) | 1 |  |
| `security_schemes.*.x-stainless-auth.scheme_keyword` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | The config placement of the extension; the spec placement is mapped on [extensions](key-mapping-extensions.md). |
| `security_schemes.*.x-stainless-auth.disable_base64` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | As above. Basic auth only. |

---

## `pagination`

Source: https://www.stainless.com/docs/sdks/configure/pagination/ (retrieved 2026-10-28). Field roles are
set by `x-stainless-pagination-property`, which is mapped on [extensions](key-mapping-extensions.md).

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `pagination[].name` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | The page class name is public surface. |
| `pagination[].type` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | offset, cursor, cursor_id, cursor_url, page_number or fake_page. **UNCONFIRMED:** what `fake_page` does. |
| `pagination[].request` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | Schema fragments. |
| `pagination[].response` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | Schema fragments. |
| `pagination[].param_location` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | query or body. |
| `pagination[].description` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | |
| `pagination[].continue_on_empty_items` | honoured | [F13](../02-spec/f13-pagination.md) | 1 | |

---

## `streaming`

Source: https://www.stainless.com/docs/sdks/configure/streaming/ (retrieved 2026-10-28).

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `streaming.on_event` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | Handlers are evaluated in order, and the first match wins. |
| `streaming.on_event[].kind` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | event, data or fallthrough. |
| `streaming.on_event[].handle` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | yield, done, error, break or continue. |
| `streaming.on_event[].event_type` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `streaming.on_event[].data_starts_with` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `streaming.on_event[].error_property` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |

---

## `query_settings` and `multipart_settings`

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `query_settings.nested_format` | honoured | [F19](../02-spec/f19-serialisation-and-presence.md) | 1 | brackets (the default) or dots. |
| `query_settings.array_format` | honoured | [F19](../02-spec/f19-serialisation-and-presence.md) | 1 | comma (the default), repeat, indices or brackets. |
| `multipart_settings.array_format` | honoured | [F19](../02-spec/f19-serialisation-and-presence.md) | 1 | comma, repeat, indices or brackets. |

---

## `settings`

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `settings.license` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | Apache-2.0, MIT, or a custom object. |
| `settings.license.name` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `settings.license.contents` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `settings.license.extension` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `settings.per_endpoint_security` | honoured | [F11](../02-spec/f11-authentication.md) | 1 | On by default from edition `2026-01-30`. `false` opts out. |
| `settings.file_header` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `settings.mock_server` | honoured (local) | [F35](../02-spec/f35-tests-and-mock-server.md) | 1 | Stainless accepted only `steady`, the mock server it ran from `@stdy/cli`. Stainlex accepts `steady` and runs its own local mock server ([F35](../02-spec/f35-tests-and-mock-server.md)). **UNCONFIRMED:** whether `@stdy/cli` remains installable after the wind-down. Raises `Config/MockServerSubstituted` (Note), because stainlex runs upstream Prism behind `scripts/mock` ([D11](../06-decisions/decision-log.md)); it names a local mock command, not a hosted service, so it raises no `Migration/HostedServiceKey` (OD-52, 2026-11-07). |
| `settings.disable_mock_tests` | honoured | [F35](../02-spec/f35-tests-and-mock-server.md) | 1 | Mock tests are free in stainlex ([P10](../01-principles/principles.md)). |
| `settings.disable_tests` | renamed → `settings.disable_mock_tests` | [F35](../02-spec/f35-tests-and-mock-server.md) | 1 | Deprecated old name, found only in the 2026-05-17 schema capture. Raises `Config/Deprecated` (Note). |
| `settings.unwrap_response_fields` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | |
| `settings.unwrap_multiproperty_response_fields` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | |
| `settings.positional_params` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | Only `false` is documented. |
| `settings.require_websocket_dependencies` | honoured | [F14](../02-spec/f14-streaming-and-websockets.md) | 1 | |
| `settings.suggest_all_potential_models` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | Widens `Model/Recommended` suggestions. |
| `settings.python.license_classifier` | honoured | [F22](../02-spec/f22-python.md) | 2 | |
| `settings.sort_schema_properties` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 3 | Not in the Stainless docs; seen in a real config (`test/fixtures/config/real/isaacus-dev-openapi/stainless.yml:108`, UNCONFIRMED as a documented key). The SDK model orders the fields of every model, inline object and params object for every target (required first, then optional; `id` and `token` lead, then by wire name) unless it is `false`, which keeps spec order (TypeScript: hypeman-ts `22f83f9d`, grid-js-sdk `417cbde7`; Go: hypeman-go `0.21.0`, onebusaway-go `1.16.0`, lithic-go `0.116.0`; Python: honcho-python-core `9be4f056`; `false`: isaacus-python `12b6674c`, isaacus-typescript `3c85fd30`). M18 tasks 1329 and 1368. |
| `settings.normalizer` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | `v1` opts out of the V2 normalizer from edition `2026-05-06`. Named on the editions page, not in the config reference. **UNCONFIRMED:** the exact form of the value. |

---

## `readme`

Source: https://www.stainless.com/docs/sdks/configure/readme/ (retrieved 2026-10-28).

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `readme.example_requests` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.default` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.headline` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.errors` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.errors.example_properties` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | Response properties shown in the error example ([raw 06](../99-method/raw/06-spec-targets-workflow-research.md)). |
| `readme.example_requests.retries` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.nested_params` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.http_agent` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.raw_response` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.timeouts` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.default_headers` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.pagination` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.streaming` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.file_uploads` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.python.raw_streaming_response` | honoured | [F22](../02-spec/f22-python.md) | 2 | Python only. It sits in the Python per-language override, `readme.example_requests.python`, which takes the same slots as the base map plus this one. |
| `readme.example_requests.python.raw_streaming_response.type` | honoured | [F22](../02-spec/f22-python.md) | 2 | UNCONFIRMED (shape inferred from the generic example, raw/01-config-schema.md:115; no capture shows these keys under the Python override). |
| `readme.example_requests.python.raw_streaming_response.endpoint` | honoured | [F22](../02-spec/f22-python.md) | 2 | UNCONFIRMED (shape inferred from the generic example, raw/01-config-schema.md:115; no capture shows these keys under the Python override). |
| `readme.example_requests.python.raw_streaming_response.params` | honoured | [F22](../02-spec/f22-python.md) | 2 | UNCONFIRMED (shape inferred from the generic example, raw/01-config-schema.md:115; no capture shows these keys under the Python override). |
| `readme.example_requests.python.raw_streaming_response.assign_to` | honoured | [F22](../02-spec/f22-python.md) | 2 | UNCONFIRMED (shape inferred from the generic example, raw/01-config-schema.md:115; no capture shows these keys under the Python override). |
| `readme.example_requests.python.raw_streaming_response.response_property` | honoured | [F22](../02-spec/f22-python.md) | 2 | UNCONFIRMED (shape inferred from the generic example, raw/01-config-schema.md:115; no capture shows these keys under the Python override). |
| `readme.example_requests.*.type` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | `request`. |
| `readme.example_requests.*.endpoint` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.*.params` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.*.response_property` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.*.assign_to` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_requests.file_uploads.file_param` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | Required in the file-upload example. |
| `readme.example_requests.file_uploads.file_path` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | Defaults to `my/file.txt` in the schema capture. |
| `readme.example_types` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | |
| `readme.example_types.object` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 |  |
| `readme.example_types.nullable` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 |  |
| `readme.example_types.enum` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 |  |
| `readme.example_types.union` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 |  |
| `readme.example_types.intersection` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 |  |
| `readme.example_types.*.type` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | **UNCONFIRMED (shape-derived):** the reference shows the value form `{type: model, ...}` for each form (config reference lines 72-76) but has no row for this key. |
| `readme.example_types.*.model` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | A dotted model path, which must resolve to a declared model. |
| `readme.example_types.*.property` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | Object, nullable, union and intersection forms. |
| `readme.example_types.*.option` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | Enum form. |
| `readme.include_stainless_attribution` | honoured (local) | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | `false` omits the generator attribution line. That is free here, where Stainless charged for it ([P10](../01-principles/principles.md)). `true` (or absent) writes an attribution that links stainlex as the generator and names Stainless only as the product stainlex is an alternative to, because naming Stainless as the generator of code it did not generate would be false (wording set 2026-12-17; it was `This SDK was generated with stainlex, an open-source SDK generator.`). The README changes, but no API changes. Raises `Migration/HostedServiceKey`. |

---

## `openapi`

Source for transforms: https://www.stainless.com/docs/openapi/transforms/reference/ (retrieved 2026-10-28).

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `openapi.transforms` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Applied in order. A failing transform raises `Transform/Failed`. |
| `openapi.transforms[].command` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | update, append, merge, remove, copy or move. The config reference shows entries without `command`, so stainlex accepts both forms. |
| `openapi.transforms[].reason` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | |
| `openapi.transforms[].args` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | |
| `openapi.transforms[].args.target` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | JSONPath-Plus. |
| `openapi.transforms[].args.target[].matches_schema` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | |
| `openapi.transforms[].args.target[].ignore` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | |
| `openapi.transforms[].args.value` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | |
| `openapi.transforms[].args.template` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | |
| `openapi.transforms[].args.keys` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | remove. |
| `openapi.transforms[].args.from` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | copy and move. |
| `openapi.transforms[].args.to` | honoured | [F5](../02-spec/f05-openapi-transforms.md) | 1 | copy and move. |
| `openapi.transformations` | renamed → `openapi.transforms` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | The old name. The reference treats the two as interchangeable; the schema capture marks this one deprecated. Raises `Config/Deprecated` (Note). |
| `openapi.transformations[].command` | renamed → `openapi.transforms[].command` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.transformations[].reason` | renamed → `openapi.transforms[].reason` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.transformations[].args` | renamed → `openapi.transforms[].args` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.transformations[].args.target` | renamed → `openapi.transforms[].args.target` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.transformations[].args.target[].matches_schema` | renamed → `openapi.transforms[].args.target[].matches_schema` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.transformations[].args.target[].ignore` | renamed → `openapi.transforms[].args.target[].ignore` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.transformations[].args.value` | renamed → `openapi.transforms[].args.value` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.transformations[].args.template` | renamed → `openapi.transforms[].args.template` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.transformations[].args.keys` | renamed → `openapi.transforms[].args.keys` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.transformations[].args.from` | renamed → `openapi.transforms[].args.from` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.transformations[].args.to` | renamed → `openapi.transforms[].args.to` | [F5](../02-spec/f05-openapi-transforms.md) | 1 | Read as its `transforms` twin when `transforms` is unset. |
| `openapi.code_samples` | honoured | [F36](../02-spec/f36-code-samples.md) | 3 | Either a provider-name string or an object of booleans. |
| `openapi.code_samples.readme` | honoured | [F36](../02-spec/f36-code-samples.md) | 3 | Writes `x-readme.samples-languages` (ReadMe.com, not the SDK README). |
| `openapi.code_samples.x-codeSamples` | honoured | [F36](../02-spec/f36-code-samples.md) | 3 | |
| `openapi.code_samples.redocly` | honoured | [F36](../02-spec/f36-code-samples.md) | 3 | |
| `openapi.code_samples.mintlify` | honoured | [F36](../02-spec/f36-code-samples.md) | 3 | |
| `openapi.code_samples.bump.sh` | honoured | [F36](../02-spec/f36-code-samples.md) | 3 | |
| `openapi.code_samples.gitbook` | honoured | [F36](../02-spec/f36-code-samples.md) | 3 | |
| `openapi.code_samples.stainless` | honoured (local) | [F36](../02-spec/f36-code-samples.md) | 3 | Writes `x-stainless-snippets` under the same name, consumed by the self-hosted docs site ([F45](../02-spec/f45-docs-site.md)) instead of Stainless Docs. Raises `Migration/HostedServiceKey`. |
| `openapi.code_sample_languages` | honoured | [F36](../02-spec/f36-code-samples.md) | 3 | |

---

## `custom_casings`

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `custom_casings.*` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | One term. Casing is public surface. |
| `custom_casings.*.initialism` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `custom_casings.*.snake` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `custom_casings.*.pascal` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `custom_casings.*.capital` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `custom_casings.*.camel` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `custom_casings.*.singular` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |
| `custom_casings.*.plural` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | |

---

## `codeflow`

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `codeflow.release_environment` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | GitHub environment name used by the publish workflows. It must match the npm and PyPI trusted-publisher entries ([publishing handover](publishing-handover.md)). |
| `codeflow.publish_packages` | honoured (local) | [F39](../02-spec/f39-publishing.md) | 2 | In Stainless the hosted app acted on it. In stainlex it controls whether the generated release workflow publishes when a release PR merges. Raises `Migration/HostedServiceKey`. |
| `codeflow.reviewers` | honoured (local) | [F38](../02-spec/f38-versioning-and-release.md) | 2 | Reviewers requested on the release PR, by the user's own CI identity rather than `stainless-app[bot]` ([config reference](../03-stainless-reference/config-reference.md): "default reviewers assigned to the release PR"). No source names conflict PRs, so stainlex requests none there. Raises `Migration/HostedServiceKey`. |
| `codeflow.code_owners` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | **UNCONFIRMED:** exact output. Stainlex writes it to a `CODEOWNERS` file. |
| `codeflow.detect_breaking_changes` | honoured | [F41](../02-spec/f41-breaking-change-detection.md) | 2 | Free here, where Stainless reserved it for Enterprise. |

---

## `constants`, `unspecified_endpoints`, `diagnostics`

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `constants.package` | honoured | [F7](../02-spec/f07-models-and-naming.md) | 1 | A map of constants exported from the root package. |
| `unspecified_endpoints[]` | honoured | [F6](../02-spec/f06-resources-and-methods.md) | 1 | For example `post /internal`. |
| `diagnostics.ignored` | honoured | [F4](../02-spec/f04-diagnostics.md) | 1 | Also suppresses stainlex's own migration codes. |
| `diagnostics.ignored.*` | honoured | [F4](../02-spec/f04-diagnostics.md) | 1 | Either `true` or a list of entries. Stainless codes are kept verbatim. |
| `diagnostics.ignored.*[].reason` | honoured | [F4](../02-spec/f04-diagnostics.md) | 1 | |
| `diagnostics.ignored.*[].location` | honoured | [F4](../02-spec/f04-diagnostics.md) | 1 | |
| `diagnostics.ignored.*[].target` | honoured | [F4](../02-spec/f04-diagnostics.md) | 1 | |
