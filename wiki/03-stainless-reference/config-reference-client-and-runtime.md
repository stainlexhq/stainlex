---
title: Config reference — client, auth, pagination and streaming
sources:
  - https://www.stainless.com/docs/reference/config/
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/configure/client/
  - https://www.stainless.com/docs/sdks/configure/pagination/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/docs/openapi/extensions/
retrieved: 2026-10-28
---

# Config reference — client, auth, pagination and streaming

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This sub-page of the [config reference](config-reference.md) covers:

- `environments`
- `security` and `security_schemes`
- `client_settings`
- `query_settings` and `multipart_settings`
- `pagination`
- `streaming`

What the generated SDKs do with these keys at runtime is described in [SDK runtime features](sdk-runtime-features.md).

**Sources.** All retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [R] | https://www.stainless.com/docs/reference/config/ |
| [S] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json |
| [C] | https://www.stainless.com/docs/sdks/configure/client/ |
| [P] | https://www.stainless.com/docs/sdks/configure/pagination/ |
| [ST] | https://www.stainless.com/docs/sdks/configure/streaming/ |

Rows are sourced from [R] unless a row says otherwise.

## `environments`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `environments.*` | URL string (may contain `{var}`) | yes [S] | first entry | Maps an environment name to its base URL. The first entry is the default. `{var}` placeholders are filled from client options that set `server_variable`. | [F10](../02-spec/f10-client-and-environments.md) |

## `security` and `security_schemes`

`security_schemes.*` follows the OpenAPI shapes: http bearer, basic or digest; apiKey; and oauth2.
`x-stainless-auth` is the only Stainless addition.

OAuth 2.0 was a paid feature [C]:
- the SDK runs the client-credentials flow itself;
- for the authorization-code flow it generates only Bearer auth.

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `security[]` | map scheme → scopes[] | no | spec `security` | Alternative auth requirement sets. An empty `{}` entry means no auth is accepted. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.type` | `http`, `apiKey` or `oauth2` | yes | — | Scheme kind. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.description` | string | no | — | Description. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.scheme` | `bearer`, `basic` or `digest` | yes (http) | — | HTTP auth scheme. Digest is skipped on unsupported targets (`Security/DigestAuthNotSupported`). | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.bearerFormat` | string | no | — | Bearer format hint. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.x-stainless-auth.scheme_keyword` | string | no | `Bearer` / `Basic` | Replaces the `Authorization` prefix, for example with `Token` [C]. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.x-stainless-auth.disable_base64` | boolean | no | — | Basic auth only: send the credentials without base64 encoding. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.in` | `header` or `query` | no | `header` [S] | Where an API key is sent. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.name` | string | yes (apiKey) | — | Header or query name for an API key. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.flows` | object | yes (oauth2) | — | OAuth flows: `implicit`, `password`, `clientCredentials`, `authorizationCode`. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.flows.*.tokenUrl` | string | yes (except implicit) | — | Token endpoint. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.flows.*.authorizationUrl` | string | yes (implicit, authorizationCode) | — | Authorization endpoint. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.flows.*.refreshUrl` | string | no | — | Refresh endpoint. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes.*.flows.*.scopes` | map | yes | — | Available scopes. | [F11](../02-spec/f11-authentication.md) |

## `client_settings`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `client_settings.opts` | map name → ClientOpt | no | `{}` [S] | Extra client constructor arguments, such as API keys. In Go these are extra request options. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.default_client_name` | string | no | `organization.name` | Name of the generated client class. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.default_client_example_name` | string | no | `client` | Variable name used for the client in examples. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `client_settings.default_env_prefix` | string | no | `organization.name` | Prefix for generated environment variable names, such as `ACME_BASE_URL`. An explicit `read_env` value is not prefixed. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.idempotency.header` | string | yes, in this form | — | Header that carries the idempotency key. The key is a `stainless-retry-<uuid>` value on non-GET requests and stays the same across retries [C]. | [F12](../02-spec/f12-retries-timeouts-idempotency.md) |
| `client_settings.omit_stainless_headers` | boolean | no | — | Stops all `X-Stainless-*` headers from being sent. Added in the 2026-03-04 changelog. | [F18](../02-spec/f18-escape-hatches.md) |
| `client_settings.default_headers` | map | no | `{}` [S] | Headers sent on every request. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.default_timeout` | ms or ISO 8601 | no | `PT60S` [S] (60 s) | Default timeout for each request. | [F12](../02-spec/f12-retries-timeouts-idempotency.md) |
| `client_settings.default_retries.max_retries` | integer | yes, in this form | `2` [S] | Retries per request. `0` disables retries. | [F12](../02-spec/f12-retries-timeouts-idempotency.md) |
| `client_settings.default_retries.initial_delay_seconds` | number | yes, in this form | `0.5` [S] | Delay before the first retry. | [F12](../02-spec/f12-retries-timeouts-idempotency.md) |
| `client_settings.default_retries.max_delay_seconds` | number | yes, in this form | `8` [S] | Cap on the exponential backoff. | [F12](../02-spec/f12-retries-timeouts-idempotency.md) |
| `client_settings.response_headers` | map string → string | no | — | No description in [R] or [S]. Purpose UNCONFIRMED. | [F18](../02-spec/f18-escape-hatches.md) |
| `client_settings.python.default_http_limits.max_connections` | integer | no | httpx default | Python connection-pool size. | [F22](../02-spec/f22-python.md) |
| `client_settings.python.default_http_limits.max_keepalive_connections` | integer | no | httpx default | Python keep-alive connection limit. | [F22](../02-spec/f22-python.md) |
| `client_settings.python.default_http_limits.keepalive_expiry` | number (s) | no | httpx default | Python idle keep-alive expiry. | [F22](../02-spec/f22-python.md) |

**Note, 2026-11-07 (M2a task 30), beside `client_settings.idempotency.header`.** The observed form of the key is
`stainless-node-retry-<uuid4>`, not the docs' `stainless-retry-<uuid>`: Anthropic's TypeScript SDK 0.85.0 writes
it ([SDK runtime features](sdk-runtime-features.md), evidence row 4), and the conformance scenario
`f12-acceptance-5` asserts `^stainless-node-retry-` against stainlex's TypeScript SDK. The row's text stays as
recorded.

### Client option — `client_settings.opts.*`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `client_settings.opts.*.type` | `boolean`, `number`, `string` or `integer` | yes | — | Value type. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.description` | string | no | — | Docstring. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.example` | any | no | — | Value used in tests and snippets. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.default` | any | no | — | Value used when the caller gives none. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.nullable` | boolean | no | — | Whether the option may be omitted. [R] describes it as "whether required". | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.read_env` | string | no | — | Environment variable the option falls back to. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.auth.security_scheme` | string | yes, in this form | — | The security scheme this option supplies credentials for. | [F11](../02-spec/f11-authentication.md) |
| `client_settings.opts.*.auth.role` | `value`, `username`, `password`, `client_id` or `client_secret` | no | — | Which credential part the option supplies. | [F11](../02-spec/f11-authentication.md) |
| `client_settings.opts.*.server_variable` | string | no | — | Fills this `{var}` in environment URLs. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.send_in_header` | string | no | — | Sends the value in this header on every request. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.send_as_query_param` | string | no | — | Fills this query param. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.send_as_body_param` | string | no | — | Fills this body param. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.send_as_path_param` | string | no | — | Fills this path param. It must be supplied on the client or on the call. | [F10](../02-spec/f10-client-and-environments.md) |
| `client_settings.opts.*.required_in_tests` | boolean | no | — | Passes the option in the generated tests. | [F35](../02-spec/f35-tests-and-mock-server.md) |

## `query_settings` and `multipart_settings`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `query_settings.nested_format` | `brackets` or `dots` | no | `brackets` [S] | Nested objects render as `a[b]=c` or `a.b=c`. | [F19](../02-spec/f19-serialisation-and-presence.md) |
| `query_settings.array_format` | `comma`, `repeat`, `indices` or `brackets` | no | `comma` [S] | Array rendering in query strings. | [F19](../02-spec/f19-serialisation-and-presence.md) |
| `multipart_settings.array_format` | `comma`, `repeat`, `indices` or `brackets` | no | per language | Array rendering in multipart bodies. When unset, each language keeps its own default (see below). | [F19](../02-spec/f19-serialisation-and-presence.md) |

Per-language defaults for `multipart_settings.array_format` when it is unset:

- TypeScript and Python: `brackets`
- Ruby and PHP: `repeat`
- Go v1: dotted `indices`
- Java, Kotlin, C# and Go v2: inherit `query_settings.array_format`

## `pagination`

The value is a single scheme or an array of named schemes.

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `pagination[].name` | string | yes (array form) | — | Scheme name, referenced by `paginated:`. | [F13](../02-spec/f13-pagination.md) |
| `pagination[].description` | string | no | — | Docstring. | [F13](../02-spec/f13-pagination.md) |
| `pagination[].type` | `cursor`, `cursor_id`, `cursor_url`, `offset`, `page_number` or `fake_page` | yes | — | Page type. `cursor_id` is the recommended choice [P]. `fake_page` is never described (UNCONFIRMED). | [F13](../02-spec/f13-pagination.md) |
| `pagination[].request` | map of schema fragments | yes | — | The request params involved, each optionally tagged with `x-stainless-pagination-property`. | [F13](../02-spec/f13-pagination.md) |
| `pagination[].response` | map of schema fragments | yes | — | The response fields involved, tagged the same way. | [F13](../02-spec/f13-pagination.md) |
| `pagination[].param_location` | `query` or `body` | no | `query` [S] | Where the page params are sent. | [F13](../02-spec/f13-pagination.md) |
| `pagination[].continue_on_empty_items` | boolean | no | — | Keeps fetching after an empty page, until no next page can be formed. | [F13](../02-spec/f13-pagination.md) |

Each field inside `request`/`response` can carry an `x-stainless-pagination-property` object with these fields:

- `purpose`
- `from_header`: read the value from this response header
- `is_top_level_array`: the response itself is the items array
- `required`

The purposes are:

| Page type | Purposes |
|---|---|
| any | `items`, `has_next_page`, `max_per_page` |
| offset | `offset_count_param`, `offset_total_count_field`, `offset_count_start_field` |
| cursor | `next_cursor_param`, `next_cursor_field`, `previous_cursor_param`, `previous_cursor_field` |
| cursor_id | `cursor_item_id`, `next_cursor_id_param`, `previous_cursor_id_param` |
| cursor_url | `cursor_url_field` |
| page_number | `page_number_param`, `current_page_number_field`, `total_page_count_field` |

## `streaming`

Handlers are tried in order and the first match wins. A `kind: fallthrough` handler belongs last [ST].

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `streaming.on_event[].kind` | `event`, `data` or `fallthrough` | no | inferred | What the handler matches: an SSE event type, a data prefix, or anything. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `streaming.on_event[].handle` | `yield`, `done`, `error`, `break` or `continue` | yes | — | The action on a match. At least one handler must `yield`. `done` drains the rest of the stream and ignores it. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `streaming.on_event[].event_type` | string, string[] or null | yes (event kind) | — | SSE event type(s) to match. `null` matches events with no `event:` line. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `streaming.on_event[].data_starts_with` | string | yes (data kind) | — | Matches when the data starts with this text, for example `[DONE]`. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `streaming.on_event[].error_property` | string | no | — | A property whose presence marks the chunk as an error. | [F14](../02-spec/f14-streaming-and-websockets.md) |

## Research of 2026-11-02 (Task 25)

These findings come from the live config reference and the client page. They were retrieved 2026-11-02;
the raw notes are in [raw evidence 09](../99-method/raw/09-m1b-research.md).

- **Precedence.** The config's `security` overrides the spec's `security`, and `security_schemes`
  overrides the spec's `components.securitySchemes`. That includes `x-stainless-auth` on a scheme.
- **Several credentials.** When more than one credential is provided, each one is sent on every request,
  subject to per-endpoint security.
  - Edition `2026-01-30` makes per-endpoint security the default. The opt-out is
    `settings.per_endpoint_security: false`.
  - Anthropic's TypeScript client merges its auth headers in a fixed order: the API key, then the
    bearer token. The rule that fixes the order is UNCONFIRMED.
- **`apiKey` in the query.** `in: query` is a documented value. No TypeScript SDK using it was found,
  so its generated form is UNCONFIRMED.
- **Page classes.** A TypeScript page class is named for its scheme's `name` in PascalCase. Knock's
  `entries_cursor` scheme gives the class `EntriesCursor`. See
  [TypeScript output observed](typescript-output-observed.md).
- **`style` and `explode`.** No source mentions them. Query encoding is described only through
  `query_settings`. The bracket diagnostics key on a parameter name that ends in `[]`. Whether Stainless
  reads `style` or `explode` at all is UNCONFIRMED.
- **`settings.suggest_all_potential_models`** (also on [README, OpenAPI and settings](config-reference-readme-openapi-settings.md)). With this flag set, `Model/Recommended`
  is raised for any schema that qualifies as a model candidate. Without it, only schemas used more than once
  are proposed.
- **The default initialisms.** `custom_casings` starts from a default set of initialisms:
  - 3ds, ach, acl, ai, api, ats, cpu, crm, db, dns, e2e, eeoc;
  - gb, gpu, hd, hris, html, http, https, id, ip, iso, jsonl, kb;
  - kyb, kyc, lfs, mb, mp3, mp4, nft, saml, sdk, sku, sms, ss, ssh, sso, url.

  `pdf` is **not** in the set. An entry with `initialism: false` removes a word from it. A plain-string
  `custom_casings` value is not documented.
