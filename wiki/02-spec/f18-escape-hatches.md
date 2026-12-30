---
id: F18
title: "Escape hatches: raw responses, undocumented requests, custom HTTP client, logging, platform headers"
status: built
area: runtime
phase: 1
depends_on: [F10, F12, F16]
stainless_keys: [client_settings.omit_stainless_headers, client_settings.response_headers]
---

# F18 — Escape hatches

**Area: runtime · Phase 1 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. An **escape hatch** is any SDK facility that reaches beyond the typed surface. Escape hatches
mean users never have to abandon the SDK when the spec lags the API. This feature specifies:
- raw responses;
- undocumented endpoints and parameters;
- retention of unknown response fields;
- per-request options;
- custom HTTP clients and middleware;
- logging;
- async clients;
- the `X-Stainless-*` platform headers.

**Target contract** (tested by [F20](f20-target-contract.md))
1. **Raw response.** Every method can return the raw HTTP response alongside, or instead of, the parsed
   value. That includes status, headers and body, and the body can still be parsed afterwards. A
   streamed raw response does not buffer the body.
2. **Request ID.** Parsed responses expose the `x-request-id` header value.
3. **Undocumented endpoints.**
   - The client offers generic verb methods (get, post, put, patch, delete).
   - They accept a path, a body, a query and options, and return a caller-chosen type or raw JSON.
   - They go through the same auth, retry, timeout, header and error pipeline as generated methods.
4. **Undocumented parameters.**
   - Every method accepts extra headers, extra query parameters and extra body properties.
   - The extras are merged last, so they override generated values.
   - A typed field can be force-omitted, or replaced with an arbitrary JSON value.
5. **Extra fields retained.** Unknown response properties are kept and readable, never dropped
   ([F19](f19-serialisation-and-presence.md)). Re-serialising a response round-trips them.
6. **Per-request options.** Each call can override `timeout`, `max_retries`, headers, query, the
   idempotency key ([F12](f12-retries-timeouts-idempotency.md)) and, where the language allows it, the
   HTTP client. Per-request options never mutate the client.
7. **Custom HTTP client.**
   - The transport is replaceable: a fetch function, an httpx client, `*http.Client` and so on.
   - Proxies and TLS settings go through that transport, never through generated code.
   - Middleware, where the language offers it (Go), runs in the order given and sees every attempt,
     including retries.
8. **Logging.**
   - The `<PREFIX>_LOG` environment variable accepts `debug`, `info`, `warn` and `error`, plus `off` in
     languages that have it. A logger option overrides the variable.
   - Debug logs include method, URL, status, retry decisions and timing.
   - Values of `Authorization`, cookies, API-key headers and any header or field bound to an auth option
     ([F11](f11-authentication.md)) are always redacted.
   - Nothing is logged by default above `warn`.
9. **Platform headers.** Unless disabled, every request carries:
   - `X-Stainless-Lang`
   - `X-Stainless-Package-Version`
   - `X-Stainless-OS`
   - `X-Stainless-Arch`
   - `X-Stainless-Runtime`
   - `X-Stainless-Runtime-Version`

   Every attempt also carries `X-Stainless-Retry-Count`, plus the timeout header for the language
   (`X-Stainless-Timeout` in whole seconds, or `X-Stainless-Read-Timeout`). A caller-supplied value for
   any of these is never overwritten.

   The `User-Agent` is `<ClientClass>/<Lang> <version>`, e.g. `Acme/JS 1.2.3`.

   The value vocabularies match existing SDKs exactly, because API owners may already parse them:
   - OS: `MacOS`, `Linux`, `Windows`, `FreeBSD`, `OpenBSD`, `iOS`, `Android`, `Other:<x>`, `Unknown`
   - Arch: `x32`, `x64`, `arm`, `arm64`, `other:<x>`, `unknown`
   - Runtime: `node`, `deno`, `edge`, `browser:<name>`, `unknown`
10. **`client_settings.omit_stainless_headers: true`** removes every `X-Stainless-*` header from
    generated SDKs. The header *names* stay `X-Stainless-*`, never `X-Stainlex-*`, so API owners'
    analytics keep working (P2).
11. **Async clients.** Where the language distinguishes them, an async client mirrors the sync client
    method for method, with identical behaviour for every item above.

**Per-language surface**

| Facility | TypeScript | Python | Go |
|---|---|---|---|
| Raw response | `.asResponse()`, `.withResponse()` | `.with_raw_response`, `.with_streaming_response` | `option.WithResponseInto(&r)` |
| Undocumented call | `client.get/post(...)` | `client.get/post(..., cast_to=...)` | `client.Get/Post(ctx, path, params, &res)` |
| Extra params | per-request `headers`/`query`/`body` | `extra_headers`, `extra_query`, `extra_body` | `WithHeader`, `WithQuery`, `WithJSONSet`/`WithJSONDel` |
| Extra fields | properties on the object | `model_extra` | `.JSON.ExtraFields` |
| Per-request | options argument, `withOptions` | `with_options()` | functional `option.*` |
| HTTP client | `fetch`, `fetchOptions` | `DefaultHttpxClient`, `DefaultAioHttpClient` | `WithHTTPClient`, `WithMiddleware` |
| Logging | `logLevel`, `logger` | stdlib `logging` | `<PREFIX>_LOG` (UNCONFIRMED for Go) |
| Async | native | `Async<Client>` (+ `[aiohttp]` extra) | n/a (goroutines) |

Java, Kotlin, Ruby, PHP and C# equivalents are listed in [raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)
and specified on each target page.

**Stainless behaviour honoured**
- The per-language facilities come from [raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md),
  confirmed in code:
  - the Python retry, read-timeout and internal raw-response headers (S21, S22);
  - `logLevel`/`logger`, redaction, `defaultHeaders`/`defaultQuery`, `fetchOptions` and
    `X-Stainless-Timeout` (S23);
  - the platform-header value vocabularies (S28);
  - Go options (S31), Java (S32) and Python (S33, S34).
- `omit_stainless_headers` comes from S2 and S3. Its default is not stated. Stainlex defaults it to
  `false`, the behaviour of every SDK observed.
- **UNCONFIRMED:** `X-Stainless-Async`, listed in raw 02, does not appear in lithic-python's base client.
  It is emitted only once verified.
- Reference: [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md).

**Out of scope**
- OpenTelemetry instrumentation. In Stainless SDKs this was customer code ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)).
- Phoning home of any kind. Platform headers go only to the user's own API (P8).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S2: https://www.stainless.com/docs/sdks/configure/client/, retrieved 2026-10-28.
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S21, S22, S33, S34: lithic-python source and README, openai-python README, retrieved 2026-10-28.
- S23, S28: openai-node `client.ts`, lithic-node `detect-platform.ts`, retrieved 2026-10-28.
- S31: openai-go `option/requestoption.go`. S32: lithic-java README. Both retrieved 2026-10-28.

**Acceptance** (conformance scenarios)
1. A raw-response call to a 200 endpoint exposes status 200, the `x-request-id` header and a body that
   parses into the typed model.
2. `client.post("/undocumented", body)` against a mock that fails once with 503 is retried and
   authenticated like a generated method.
3. A response with an unknown property `foo` exposes `foo` through the language's extra-fields accessor.
4. With `debug` logging, an authenticated request's log contains no credential value.
5. With `omit_stainless_headers: true`, the mock sees no `X-Stainless-*` header. Without it, the mock
   sees all six platform headers plus the retry count.

---

**Depends on:** [F10](f10-client-and-environments.md), [F12](f12-retries-timeouts-idempotency.md),
[F16](f16-errors.md)
**Applies:** [P2, P4, P7, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**Status note, 2026-11-06 (M2a step 0).** TypeScript `defaultHeaders` and `defaultQuery` are confirmed:
Anthropic's TypeScript SDK 0.85.0 declares both as public client options and merges them into every request
([evidence rows 3 and 10](../03-stainless-reference/typescript-output-observed.md#m2a-runtime-evidence-2026-11-06)).
The open item for them in [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md) and the
[TypeScript target](../03-stainless-reference/targets/typescript.md) (a "raw 02 gap") is resolved, and the list in
"Stainless behaviour honoured" above stands as written.

**Status note, 2026-11-07 (M2a task 32, contracts 9 and 10, AN-M2a rows 3 and 8).** TypeScript sends the
platform headers, the `User-Agent` and honours `omit_stainless_headers`.
- **Platform headers.** The runtime's `internal/detect-platform.ts` reads them once, on the first request,
  from typed `globalThis` reads: Deno, an edge runtime, Node, then a browser's user agent.
  - `X-Stainless-Lang` is `js` and `X-Stainless-Package-Version` is `VERSION`.
  - The OS, arch and runtime values are contract 9's vocabularies. A Deno `windows` is `Other:windows`,
    as in the reference SDK.
  - The values are read at run time in the shipped SDK, so the generator stays deterministic (P3).
- **`User-Agent`.** It is `` `${this.constructor.name}/JS ${VERSION}` ``. `VERSION` is `0.1.0-alpha.1`
  in `src/version.ts` until F37 or F38 supplies a release version (ruling N3).
- **`omit_stainless_headers: true`** drops the six platform headers, `X-Stainless-Retry-Count` and
  `X-Stainless-Timeout`. The `User-Agent` stays. The default is `false`.
- **Not handled (UNCONFIRMED).**
  - A configured default header that names an `X-Stainless-*` header is still sent with
    `omit_stainless_headers: true`. Contract 10 says "every", but how Stainless treats a user's own
    header is not known, so none is dropped.
  - A configured `User-Agent` or `X-Stainless-*` default header replaces the client's value.
- **Acceptance 5** is split into `f18-acceptance-5-a` (fixture `client-core`) and `f18-acceptance-5-b`
  (fixture `client-quiet`, which adds `omit_stainless_headers: true`), as protocol X7 allows.

**Status note, 2026-11-07 (M2a task 32 fix round 1).**
- **`X-Stainless-Timeout`** is sent only for a call or method timeout, never the client's own (ruling
  OD-42; see the F12 note of the same date).
- **The `getPlatformHeaders` import** is written in the client's `clientImports` slot, and only when
  the platform headers are sent. An SDK with `omit_stainless_headers: true` does not import it.
- **Accepted:** with `omit_stainless_headers: true`, `buildHeaders` keeps its `retryCount` parameter,
  which is then unused. The signature is the reference SDK's, and a replay passes the count.

**Status note, 2026-11-07 (M2a task 33, contracts 3 to 7, acceptance 2 and 3).**
- **`fetchOptions`.** TypeScript has the `fetchOptions` client option and instance field, and a per-request
  `fetchOptions`. Both are typed `MergedRequestInit`, the reference SDK's name: a `RequestInit` without
  `body`, `headers`, `method` or `signal`. `buildRequest` lays the client's, then the call's, over the built
  request, as the reference SDK does, so `prepareRequest` sees them. `withOptions` carries them.
  - **UNCONFIRMED, deferred:** the reference SDK widens the type with each runtime's own `RequestInit`
    (undici, Bun, node-fetch). Stainlex uses the global `RequestInit` alone.
- **A custom `fetch`** is called with no `this` (since task 22; now tested).
- **Undocumented calls** are the client's `get`, `post`, `put`, `patch` and `delete` helpers, which go
  through `request()`. The conformance driver calls one for a target of that name with the args
  `{path, body, query}` when the name map has no such method.
- **Undocumented params.** A param the method does not declare reaches the body through the params rest
  spread on a method with a body, and the query on a GET that declares a query. `options.body` and
  `options.query` replace them. This already shipped; task 33 adds the tests.
- **Acceptance 2 and 3** are `f18-acceptance-2` and `-3`, on the `client-core` fixture.

**Status note, 2026-11-07 (M2a task 34, contract 8, acceptance 4).** TypeScript logs requests, with the
credentials redacted.
- **Options.** `logLevel` (`off`, `error`, `warn`, `info`, `debug`; default `warn`) beats `<PREFIX>_LOG`.
  A bad value is warned about and ignored. `logger` defaults to `console`. `withOptions` carries both.
  The prefix comes from the template's `logEnvName` value slot.
- **Lines.** The runtime's `internal/utils/log.ts` writes the reference SDK's lines: `sending request` at
  debug, then the response or connection failure at info and debug, with the retry decision and timing.
  A retry names the call's first attempt as `retryOf`. The calls live in log helpers, so `makeRequest`
  keeps its complexity (21).
- **Redaction.** The values of `authorization`, `cookie` and `set-cookie` are always `***`. So are the
  SDK's API-key header and query names, in headers and in the URL. The client's `#redactedLogNames`
  holds those names (N5). It is a private field, not a static, because the template's member ordering
  puts statics first. Per OD-32, the scheme names are the whole list. The options a line prints drop
  their `headers`, so the OAuth2 token request's `Basic` pair never shows (OD-37).
- **Deviation.** Unlike the reference SDK, no `response parsed` line with the body is written. A body
  can carry a credential, such as an OAuth2 `access_token`. `APIResponseProps` still has
  `requestLogID`, `retryOfRequestLogID` and `startTime`.
  *Superseded in part, 2026-12-05 (M7 task 636):* a `[<id>] response parsed` debug line is now written,
  as the reference's is and as hypeman-ts `22f83f9d` `tests/index.test.ts` requires, but with only the
  status and duration: still no body, and no URL. A bad log level is now warned about in the reference
  wording, `<source> was set to "<value>", expected one of [...]`
  ([observed, AN-M7 7](../03-stainless-reference/typescript-output-observed-2.md)).
- **`client_settings.response_headers`** stays `Config/NotYetHonoured` (M2-Q42).
- **Acceptance 4** is `f18-acceptance-4` on `basic`. `f18-log-query-api-key` (`auth`) and
  `f18-log-oauth-token-request` (`auth-oauth`) cover the query key and the token request. A basic pair
  is covered by a generated-SDK test, because no conformance fixture has basic auth. The harness adds
  `client.captureLogs`, `expect.logs` with `present` and `absent`, the report's `logs`, and the
  neutral option `log_level`.
- **`fetchOptions` from JavaScript (task 33 review minor 1).** Leaving out `headers`, `body`, `method` and
  `signal` from `MergedRequestInit` holds at compile time only. A JavaScript caller's `headers` or `body`
  replaces the built value, as in the reference SDK.
- **Constructor names.** An option named `log_env_name`, `default_log_level`, `parse_log_level` or
  `console` would shadow a name the constructor reads. It is refused as `clientMemberCollision`.

**Status note, 2026-11-07 (M2a task 34 fix round 1).**
- **Own wording.** `log.ts` is re-expressed in stainlex's own structure.
  - `writeLog` checks the level on each line. Nothing is cached.
  - The levels are an ordered list, and attempt IDs are a counter, `log_<n>`.
  - The bad-level warning and the info and debug lines use stainlex's own wording, such as
    `[log_3, retry of log_1] GET <url>: 503 after 12ms, retrying (1 left)`.
  - Two names come from the reference SDK. One is the five level names (AN-M2a row 9). The other is
    `sending request`, which the brief's acceptance-4 scenario pins.
- **More redaction.** A redacted name in the call's own `query`, or in an object or form `body`, is
  `***`. So is a redacted query value inside an error message or a failed response's text.
- **`readEnv`** joins the constructor names an option may not take.

**Status note, 2026-11-10 (M3 task 236, deeper redaction; documented divergence).**
- **Reference check.** The Anthropic reference SDK's `formatRequestDetails` (0.85.0, `internal/utils/log`)
  drops the options' `headers` and redacts header values only. It redacts no `query`, `body` or message
  text, so every redaction of those is stainlex's own addition (see the 2026-11-07 fix round 1 note).
- **Divergence.** The walk of the options' `query` and object `body` now enters nested plain objects and
  arrays, to 8 levels. A subtree deeper than that is written as `***` whole, so a deep credential never
  reaches the log. Other values (dates, class instances) are kept. A redacted name in a message is also
  matched with any of its characters percent-encoded (`api%5Fkey=`), as `redactURL` already did.
- **Parity.** No parity case compares `log.ts` with the reference, so no row needed an entry. The
  conformance fixtures' copies of `log.ts` are build output, regenerated, never edited.

**Status note, 2026-11-10 (M3 task 236 fix round 1).**
- A top-level array body is walked like an object body.
- The walk keeps a memo of the objects it entered, so a shared reference is walked once and a cycle is
  written as `[Circular]` (chosen over `***`: it names why the value is missing and holds no credential).
  Its cost is the number of distinct objects, not the number of paths to them. The 8-level cap stays.
- A `__proto__` key of a parsed body is kept as an own entry.
- A space in a redacted name also matches `+` in message text, as the URL redaction already decodes it.

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 5 pass as the conformance scenarios `f18-acceptance-1` to `-5-b` (`escapeHatches` row); the deeper log redaction is task 236 (OM-3). `.asResponse()` and `_thenUnwrap` are phase 2 (OD-76) and do not hold the page.

**Status note, 2026-11-12 (M5c task 496): `.asResponse()` and `_thenUnwrap` are built.** They are no longer phase 2. The TypeScript runtime's `APIPromise` (`runtime/src/core/api-promise.ts`) has had both since task 495 wrote the file fresh from the pinned evidence (`typescript-output-observed.md` row 7: `core/api-promise.ts:38-42` for `_thenUnwrap`, `:55-57` for `asResponse`, `:71-74` for `withResponse`). `asResponse()` resolves the request's own `Response` without reading its body, and settles to the request's failure without parsing. `_thenUnwrap(transform)` is a new `APIPromise` over the same response promise whose parse step maps the parsed body and attaches the request ID, so `asResponse()` stays unread and `withResponse()` gives the mapped body. Task 496 adds the runtime unit tests for these (same `Response` object, status and headers, no parse, failure passthrough, a throwing transform, one parse per unwrapped promise). The writer output is unchanged, so no parity row or determinism hash moves.

**Status note, 2026-12-26 (M10, CB-2, contract 8).** What every log hides, in all four targets that log: the values of
`access_token`, `client_secret`, `refresh_token` and `authorization`, in a JSON, form, multipart or text body, in an
address and in a header, whatever the SDK's own schemes are.
- **Go and the CLI** log bodies, so the OAuth2 token response was the danger. `option.WithDebugLog` also hides the API's
  own credential headers and query parameters now, which it printed before.
- **Python** also hid nothing in a body, in the URL of its retry line, or in the URL that httpx quotes in a logged
  traceback. It hides all three.
- **TypeScript** also hid nothing in a body sent as text or multipart.
- Scenarios: `f18-log-oauth-token-request` and `f18-log-secret-fields`.

**Status note, 2026-12-26 (review of CB-2, contracts 7 and 8).** One list of names, headers, addresses and texts, `test/fixtures/log-secrets/cases.json`, now gives the log line that every target's runtime tests expect, so the rule means the same in all four.
- **Names.** A field is hidden when its name ends in `access_token`, `client_secret` or `refresh_token`, with `_`, `-` or
  nothing between the words, in any case and after any prefix: `oauthAccessToken`, `auth[client-secret]`. So is one that
  ends in `authorization`, after a separator or a change of case. `tokenCount`, `max_tokens`, `next_page_token` and
  `preauthorization` show.
- **The API's own query keys** are hidden in every address, form and body too, in any case, because a server may send the
  request's query back in a `Link` or `Location` header or in a body's `next`. A body field that only shares its name with
  such a key is hidden as well, which the doc of `logLevel` (TypeScript) and of `WithDebugLog` (Go) says. The API's own key
  headers, and `cookie`, are hidden as headers only.
- **`authorization` in a body** is hidden when it is a text, or a list that holds one. An object, such as the
  authorization of a card payment, is walked.
- **Where it looks.** JSON, forms and multipart bodies; an address or JSON quoted in a text or in a header's value; and
  `Authorization: …` in any text, up to the end of its line. The `&` of an address may be written `&amp;` or `&`. The user part of an address is dropped. Nothing else is
  covered: XML, a name after `;` or `,`, a single-quoted key, an address that is itself
  percent-encoded inside another, and, in Python and TypeScript, a multipart body that the caller wrote as one text.
- **HTTP text** (Go and the CLI) is not parsed, so after a secret inside JSON that is itself a JSON string, or after a
  quoted `Authorization: …`, the rest of the text or line is hidden too. Python and TypeScript cut JSON that they cannot
  parse at its first secret; in a traceback Python cuts it only to the end of the line, so the error's type and message stay.
- **TypeScript** walks an object of any class as `JSON.stringify` sends it, and prints `options.path` redacted. It reads the
  path, headers, body and message of a request only when the client's level lets the line through.
- **Cost.** Reading a text takes time linear in its length: the list also holds texts of 1,000,000 characters that a
  pattern which goes back over its input would read for minutes, and every target reads each within 5 seconds.
- **Go middleware (contract 7).** A middleware also sees the request for an OAuth2 token. One that sets `Authorization` or
  an API-key header on every request replaces that request's own credential, and sends its own to the token host, which may
  be another company's. Compare `req.URL.Host` before adding a credential. The README of an SDK with client credentials
  says so.
