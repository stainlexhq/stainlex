---
title: SDK runtime features
sources:
  - https://www.stainless.com/docs/sdks/configure/client/
  - https://www.stainless.com/docs/sdks/configure/pagination/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/docs/sdks/configure/websockets/
  - https://www.stainless.com/docs/sdks/configure/webhooks/
  - https://www.stainless.com/docs/sdks/configure/unstable-or-undocumented-endpoints/
  - https://www.stainless.com/docs/design/runtime-request-validation/
  - https://www.stainless.com/docs/openapi/requirements/
  - https://www.stainless.com/docs/reference/config/
  - https://github.com/lithic-com/lithic-node
  - https://github.com/lithic-com/lithic-python
  - https://github.com/lithic-com/lithic-go
  - https://github.com/openai/openai-python
retrieved: 2026-10-28
---

# SDK runtime features

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page describes the behaviour that every Stainless-generated SDK
shared, whatever its language. Stainlex treats that behaviour as the **target contract**
([F20](../02-spec/f20-target-contract.md), [P7](../01-principles/principles.md)).

Per-language detail is on the [target pages](targets/index.md). The config keys are on
[config reference — client and runtime](config-reference-client-and-runtime.md).

**Sources.** All were retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [C] | https://www.stainless.com/docs/sdks/configure/client/ |
| [P] | https://www.stainless.com/docs/sdks/configure/pagination/ |
| [ST] | https://www.stainless.com/docs/sdks/configure/streaming/ |
| [WS] | https://www.stainless.com/docs/sdks/configure/websockets/ |
| [WH] | https://www.stainless.com/docs/sdks/configure/webhooks/ |
| [U] | https://www.stainless.com/docs/sdks/configure/unstable-or-undocumented-endpoints/ |
| [V] | https://www.stainless.com/docs/design/runtime-request-validation/ |
| [OR] | https://www.stainless.com/docs/openapi/requirements/ |
| [R] | https://www.stainless.com/docs/reference/config/ |
| [RM] | Generated READMEs, as observed in [raw 02](../99-method/raw/02-sdk-runtime-and-targets.md): lithic-node, lithic-python, lithic-go and openai-python |

Claims sourced only from [RM] describe what particular customer SDKs did. They are not documented generator
guarantees.

---

## Summary of defaults

| Behaviour | Default | Source | Stainlex |
|---|---|---|---|
| Retries | 2 (3 attempts in total) | [C], [R] | [F12](../02-spec/f12-retries-timeouts-idempotency.md) |
| Backoff | Exponential, starting at 0.5 s, capped at 8 s, with 25 % jitter | [C] | F12 |
| Retried conditions | Connection errors, 408, 409, 429, ≥500 | [C] | F12 |
| Timeout | 60 s (`PT60S`) | [C], [R] | F12 |
| Idempotency key | `stainless-retry-<uuid>` on every non-GET request, in the configured header | [C] | F12 |
| Query encoding | Nested objects as brackets, arrays as comma-separated | [R] | [F19](../02-spec/f19-serialisation-and-presence.md) |

**Note, 2026-11-07 (M2a task 30), beside the idempotency row.** The observed form of the key is
`stainless-node-retry-<uuid4>`, not the docs' `stainless-retry-<uuid>`: Anthropic's TypeScript SDK 0.85.0 writes
it ([evidence row 4](typescript-output-observed.md#m2a-runtime-evidence-2026-11-06); `client.ts:507`), and the
conformance scenario `f12-acceptance-5` asserts `^stainless-node-retry-` against stainlex's TypeScript SDK. The
docs' text in the row stays as recorded.

## Authentication

- **Where it comes from.** The spec's `security` and `securitySchemes`, which can be overridden in config.
  Credentials normally come from client options that read environment variables [C].
- **Supported schemes** [C]:
  - HTTP Bearer
  - API key in a header
  - HTTP Basic, with options that take the roles `username` and `password`
  - several API keys at once, all of them sent when all are provided
  - optional auth, written as an empty `{}` security entry
  - a custom `Authorization` prefix, set with `x-stainless-auth.scheme_keyword`
- **API key in the query string.** `security_schemes.*.in: query` exists in the config schema [R]. How each
  SDK behaves with it is UNCONFIRMED.
- **OAuth 2.0 client credentials.** A paid feature. The SDK fetches the token from `tokenUrl` on the first
  request, caches it, refreshes it when it expires, and retries failures under the normal retry policy [C].
- **OAuth 2.0 authorization code.** Not generated. Users pass a Bearer token and use a third-party OAuth
  library for the flow [C].
- **Per-endpoint security.** From edition `2026-01-30`, the SDK sends only the schemes the operation allows
  ([editions](editions.md)). Owner: [F11](../02-spec/f11-authentication.md).

## Environments and client options

- **Environments.** Named base URLs. The first is the default. Users can also override the base URL, through
  a `<PREFIX>_BASE_URL` environment variable among other routes [R][RM].
- **Client options.** Each option can:
  - read an environment variable;
  - have a default value;
  - be sent as a header, query, body or path parameter;
  - fill a `{var}` in an environment URL.

  In Go, options are request options rather than constructor fields [C]. Owner:
  [F10](../02-spec/f10-client-and-environments.md).

## Retries, timeouts and idempotency

- **Disabling retries.** Users set `max_retries: 0`, or the API responds with `X-Should-Retry: false` [C].
- **Server control.** `X-Should-Retry: true` forces a retry and `false` prevents one. Any other value, or no
  header, means the default rules apply [C].
- **Retry-After.** `Retry-After` (seconds) and `Retry-After-Ms` are honoured when the value is positive and
  under one minute [C].
- **Timeouts.** A timeout raises a timeout error, and timeouts are retried [RM]. Go has no default timeout:
  it relies on `context` deadlines, with a per-attempt `WithRequestTimeout` [RM].
- **Idempotency.** The idempotency header value stays the same across retries of one call. Every SDK lets
  the caller override it [C].
- **Per-method overrides.** `default_request_options.timeout` and `max_retries` [R].
- Owner: [F12](../02-spec/f12-retries-timeouts-idempotency.md).

## Pagination

- **Page types.** `cursor`, `cursor_id` (the recommended choice), `cursor_url`, `offset` and `page_number`.
  `fake_page` also appears in the schema but is never explained [P][R].
- **Helpers.** Every SDK gets an auto-iterator that fetches the next page while looping, plus manual
  helpers: has-next-page, get-next-page and page info [P][RM].
- **Which methods are paginated.** Methods named `list_*` that match a scheme are paginated automatically;
  others opt in with `paginated:` [P].
- Owner: [F13](../02-spec/f13-pagination.md).

## Streaming (SSE and JSONL)

- **Paid at Stainless.** SSE was a paid feature [ST].
- **One endpoint, two modes.** A request parameter (`param_discriminator`, for example `stream`) switches
  the response between JSON and a stream.
  - TypeScript and PHP: an overload taking `stream: true`.
  - Python, Go and others: a separate streaming method, because the return types differ [ST].
- **Always-streaming endpoints** set `param_discriminator: null`.
- **Event handling.** Events go through the ordered `streaming.on_event` handlers: `yield`, `done` (drain
  the rest and ignore it), `error`, `break` and `continue` [ST].
- Owner: [F14](../02-spec/f14-streaming-and-websockets.md).

## WebSockets

- **Status.** Experimental, TypeScript and Python only, declared with a method of `type: websocket` [R][WS].
- **Events.** Client and server events are discriminated unions.
- **Python helpers.** Python generates helpers named from `event_name_separator`.
- **Limit.** One WebSocket method per resource.
- **Optional dependencies.** WebSocket dependencies are optional unless
  `settings.require_websocket_dependencies` is set [WS][R].
- Owner: F14.

## File uploads and binary responses

- **Declaring uploads.** Uploads come from `multipart/form-data` properties declared with
  `type: string, format: binary` [C].
- **Language helpers.** Each language accepts its usual file values [C][RM]:
  - TypeScript: streams, `File` and fetch `Response`, plus `toFile`.
  - Python: bytes, file objects, `PathLike`, or a tuple.
  - Go: `io.Reader`.
  - Java and Kotlin: `Path`, `InputStream` or `byte[]`.
  - Ruby: `Pathname` or `StringIO`.
- **Arrays.** `multipart_settings.array_format` controls how arrays are encoded.
- Owner: [F15](../02-spec/f15-file-uploads.md).

## Errors

The error hierarchy observed in [RM] has one base API error. Under it sit a connection error, which has a
timeout subclass, and a status error. The status error has these subclasses:

| Status | Class |
|---|---|
| 400 | BadRequest |
| 401 | Authentication |
| 403 | PermissionDenied |
| 404 | NotFound |
| 409 | Conflict |
| 422 | UnprocessableEntity |
| 429 | RateLimit |
| ≥500 | InternalServer |
| other | a generic status error |

Language differences:
- Go returns a single `*Error` with request and response dump helpers.
- Java, Kotlin and C# add IO, retryable and invalid-data exceptions.

The class names differ slightly from language to language. Owner: [F16](../02-spec/f16-errors.md).

## Webhooks

- **Paid at Stainless** [WH].
- **What is generated.** A `webhook_unwrap` method parses a payload into the event union from the spec's
  `webhooks` section, using a `discriminator`.
- **Verification.** When `webhook_key_opt` names a client option, the method first verifies the Standard
  Webhooks signature: HMAC-SHA256 over the `webhook-id`, `webhook-timestamp` and `webhook-signature`
  headers. The key encoding defaults to base64.
- **Unverified variant.** Setting `webhook_key_opt: null` produces a method that does not verify.
  Customers often shipped both variants [WH][R].
- Owner: [F17](../02-spec/f17-webhooks.md).

## Escape hatches

| Facility | Behaviour | Source |
|---|---|---|
| Raw responses | Access to headers, status and the raw body alongside the parsed value, for example `.withResponse()` (TS), `.with_raw_response` (Python), `WithResponseInto` (Go), `withRawResponse()` (JVM). A request ID is read from `x-request-id`. | [RM] |
| Undocumented endpoints | Generic `get`/`post`/`request` methods on the client call any path. Stainless recommends this for unstable endpoints rather than putting them in the SDK. | [U][RM] |
| Extra params | Extra headers, query and body fields on any call, for example Python `extra_*`, Go `WithJSONSet` and JVM `putAdditional*`. Unknown response fields are kept (`model_extra`, `ExtraFields`). | [RM] |
| Per-call options | Override retries, timeout and headers on a single call. | [RM] |
| Custom HTTP client | TS `fetch`/`fetchOptions`, Python httpx client, Go `WithHTTPClient` plus middleware, JVM pluggable client (OkHttp by default), PHP PSR-18. | [RM] |
| Logging | A `<PREFIX>_LOG` environment variable. TS also has `logLevel` and accepts a custom logger, with auth headers redacted. | [RM] |

Owner: [F18](../02-spec/f18-escape-hatches.md).

## Platform headers

Every SDK sends these headers on every request [C]:

| Header | Meaning |
|---|---|
| `X-Stainless-Arch` | CPU architecture |
| `X-Stainless-Lang` | SDK language |
| `X-Stainless-OS` | Operating system |
| `X-Stainless-Package-Version` | SDK version |
| `X-Stainless-Runtime` | Runtime name |
| `X-Stainless-Runtime-Version` | Runtime version |
| `X-Stainless-Retry-Count` | 0 for the first attempt, then 1, 2 and so on |
| `X-Stainless-Timeout` | Overall timeout in seconds, only when set |
| `X-Stainless-Read-Timeout` | Per-chunk read timeout, only when set |

Language extras:
- Python adds `X-Stainless-Async`.
- Java and Kotlin add `X-Stainless-Kotlin-Version` and `X-Stainless-OS-Version`.
- MCP servers add `X-Stainless-MCP: true`.

`client_settings.omit_stainless_headers` suppresses every header in this section. It exists for APIs with
strict header allow-lists, and it costs the API owner the client telemetry [C]. Stainlex keeps the
mechanism but never phones home ([P8](../01-principles/principles.md)). Owner: F18.

## Serialisation, nullability and validation

- **Nullable versus omitted.** SDKs distinguish a field that was omitted from one sent as null [RM]:
  - Python uses `None` plus `model_fields_set`.
  - Go v2 uses `param.Opt` and `omitzero`.
  - Java and Kotlin use `JsonField` and `JsonMissing`.
- **Enums are open.** Unknown values are tolerated [RM].
- **Defaults are not sent.** Schema `default` values are never sent unless the schema sets
  `x-stainless-useDefault`. `readOnly` fields are left out of request types [OR].
- **No runtime request validation.** Requests are checked only by the type system, not at runtime. Stainless
  gave four reasons: code size, performance, forward compatibility, and the need to send undocumented values [V].
- **Response validation.** Java and Kotlin validate lazily, with an opt-in `validate()` [RM]. Strict
  response validation in Python is UNCONFIRMED.
- Owner: [F19](../02-spec/f19-serialisation-and-presence.md).

## Async

| Language | Async model [RM] |
|---|---|
| Python | A separate async client, with an optional aiohttp backend |
| Java | `.async()`, returning `CompletableFuture` |
| Kotlin | `suspend` functions, with `Flow` for paging |
| TypeScript, C# | Async throughout |

## Open items (UNCONFIRMED)

- Query-string API keys at runtime.
- TypeScript `defaultHeaders` and `defaultQuery` options.
- Strict validation in Python.
- Per-language default timeouts for PHP and C#.
- The purpose of `client_settings.response_headers`.

**Status note, 2026-11-06 (M2a step 0).**
- The open item "TypeScript `defaultHeaders` and `defaultQuery` options" is **resolved**: Anthropic's TypeScript
  SDK 0.85.0 has both as public client options
  ([evidence rows 3 and 10](typescript-output-observed.md#m2a-runtime-evidence-2026-11-06)).
- The idempotency row above records the docs' `stainless-retry-<uuid>`. The code form observed in the TypeScript
  SDK is `stainless-node-retry-<uuid4>`, sent on non-GET requests only (evidence row 4; `client.ts:507`). The
  docs' text stays as recorded.
