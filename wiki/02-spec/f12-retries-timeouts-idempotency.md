---
id: F12
title: Retries, timeouts and idempotency
status: built
area: runtime
phase: 1
depends_on: [F10]
stainless_keys: [client_settings.default_timeout, client_settings.default_retries, client_settings.default_retries.max_retries, client_settings.default_retries.initial_delay_seconds, client_settings.default_retries.max_delay_seconds, client_settings.idempotency, client_settings.idempotency.header, "resources.*.methods.*.default_request_options", "resources.*.methods.*.default_request_options.timeout", "resources.*.methods.*.default_request_options.max_retries"]
---

# F12 — Retries, timeouts and idempotency

**Area: runtime · Phase 1 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. Every generated SDK retries transient failures with exponential backoff, bounds each attempt
with a timeout, and can send an idempotency key that stays the same across retries. A user switching
languages must get exactly the same retry behaviour, so the numbers below are a contract, not a
suggestion (P7).

**Must do**
- **Config values.**
  - Read `client_settings.default_retries` (`max_retries`, `initial_delay_seconds`, `max_delay_seconds`)
    and `client_settings.default_timeout` (milliseconds or an ISO 8601 duration such as `PT60S`).
  - Read the per-method `default_request_options` (`timeout`, `max_retries`).
  - An unparsable duration is a config Error.
- **Generated defaults.**
  - Bake the resolved config values into the client as its defaults.
  - Expose all of them as constructor options and per-request options.

**Target contract** (tested by [F20](f20-target-contract.md))
1. **Defaults.**
   - 2 retries (3 attempts in total), 0.5 s initial delay, 8 s maximum delay.
   - A 60 s timeout. Python also uses a 5 s connect timeout.
   - `max_retries: 0` means exactly one attempt.
2. **Precedence.** A per-request option beats the method's `default_request_options`, which beats a
   constructor option, which beats the config default.
   **Known divergence (Python):** the observed Python method default applies only while the client keeps
   the default timeout, so a constructor or `copy` timeout beats it. Reproduced under the Stainless-defined
   editions ([F20](f20-target-contract.md) divergence table; [F22 client-core notes](f22-python-client-core.md)).
3. **What is retried.**
   - Connection failures and timeouts are retried.
   - Responses with status 408, 409, 429 or ≥ 500 are retried.
   - Nothing else is retried.
   - A response header `x-should-retry: true` forces a retry, and `false` forbids one. Either value
     overrides the status rule.
   - A request whose body is a non-replayable stream is not retried.
4. **Server-directed delay.**
   - Read `retry-after-ms` (milliseconds) first, then `retry-after` as seconds, then `retry-after` as an
     HTTP date.
   - Use the value when it is between 0 and 60 s inclusive. It is **not** capped by
     `max_delay_seconds`.
   - Otherwise fall back to backoff.
   - Stainless's two codebases disagree at 0: Node honours `0`, Python does not. Stainlex picks
     "honour 0".
5. **Backoff.**
   - The delay before retry *n* (0-based) is `min(initial × 2ⁿ, max) × (1 − 0.25 × U)`, where `U` is
     uniform in [0, 1).
   - The jitter is subtractive, so delays fall between 0.75 and 1.0 of the base: 0.375–0.5 s, then
     0.75–1 s, and so on.
   - The conformance suite injects `U` and the clock, and asserts exact delays.
6. **Timeout scope.**
   - A timeout bounds one attempt, not the whole call.
   - A timed-out attempt raises the timeout error ([F16](f16-errors.md)) only after retries are
     exhausted. Until then, it counts as a retryable failure.
7. **Idempotency key.** When `client_settings.idempotency.header` is set:
   - Every non-GET request carries that header.
   - The value is generated **once per logical call, before the first attempt**, and resent unchanged on
     every retry.
   - A key supplied by the caller, through a per-request option or an explicit header, is never
     overwritten.
   - The value is `stainless-<lang>-retry-<uuid4>`, e.g. `stainless-node-retry-…` or
     `stainless-python-retry-…`, matching existing SDKs byte-for-byte in format. The Go prefix is
     UNCONFIRMED.
8. **Retry visibility.** Every attempt carries `X-Stainless-Retry-Count` (0 on the first attempt) and its
   timeout header, unless the caller set them or `omit_stainless_headers` is on
   ([F18](f18-escape-hatches.md)).
9. **Auth token requests** ([F11](f11-authentication.md)) follow the same policy.

**Per-language surface**
- **TypeScript:** `maxRetries` and `timeout` (ms) in the constructor and per request; `idempotencyKey`
  per request.
- **Python:** `max_retries`, and `timeout` as a float or `httpx.Timeout`; per call through
  `client.with_options(...)` or the `timeout=` argument.
- **Go:**
  - `option.WithMaxRetries(n)`, `option.WithRequestTimeout(d)` (per attempt) and
    `option.WithMaxRetryDelay(d)`.
  - **Known divergence:** Stainless's Go SDKs have no default timeout. They rely on `context` deadlines.
    Stainlex keeps that behaviour, for public-surface parity (P2), and records it as a documented
    per-language exception to the contract. [F23](f23-go.md) owns it.

**Stainless behaviour honoured**
- The defaults 2 / 0.5 s / 8 s / 60 s, the 25 % jitter, the idempotency header and the
  key format come from S2. Generated SDK source shows the format as `stainless-<lang>-retry-<uuid4>`
  (lithic-node: `stainless-node-retry-`). The keys come from S3.
- The exact retry decision, the server-delay parsing, the 60 s bound, the jitter formula and stable keys
  across retries were confirmed in lithic-python (S21, S22), openai-node (S23) and lithic-node (S24).
- Python's in-code comment calls the jitter "plus or minus half a second", which its own formula
  contradicts. Stainlex follows the formula.
- OpenAI's 600 s timeout is that customer's override, not the generator default (S23).
- Reference: [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md).
- **Note, 2026-11-07 (M2a task 28, rulings M2-Q45 and N8).** These are stainlex's own and UNCONFIRMED
  against Stainless, unless a ruling is named:
  - **Durations.** A non-negative integer is milliseconds. An ISO 8601 duration
    `P[nD][T[nH][nM][n[.n]S]]` is converted, a fractional result rounded to the nearest millisecond.
    Years, months, weeks and any other value are `Config/InvalidDuration` (Error) at the key, and the
    default applies. The config reference says only "ms or ISO 8601".
  - **One parser.** The config schema now checks `client_settings.default_timeout` and a method's
    `default_request_options.timeout` only as a number or a string (and `null` for the method).
    The SDK model's `DurationService` owns the grammar, so a bad value is reported beside every other
    finding instead of stopping the run. An editor using the JSON schema no longer flags a bad
    duration string on these two keys. The Terraform timeouts keep their schema pattern (F29).
  - **Client values.** `default_timeout` fills the client's `DEFAULT_TIMEOUT`. `default_retries` fills
    the default `maxRetries` and the two backoff delays, held in milliseconds and written in seconds.
    A key left out keeps its default.
  - **Method defaults (M2-Q45, D79).** A method's `timeout` and `max_retries` are written as
    `{ …entries, timeout: 2000, maxRetries: 0, ...options }`, so a per-request option beats the
    method, which beats the constructor, which beats the config (contract 2). A `$client` method
    honours them too. An alias carries its target's, and its own `default_request_options` is
    `Config/NotYetHonoured` (Error), as its other override keys are.
  - **`timeout: null` (N8)** is `Config/NotYetHonoured` (Error) at the key. Whether it means "no
    timeout" or "the client's timeout" is UNCONFIRMED, so the client's timeout applies.
  - A negative or fractional `max_retries`, and a negative delay, are written as given; nothing
    refuses them yet (amended by fix round 1, below).
  - Task 27's refusal of `resources.$client.default_request_options` (resource level, `headers`
    only) stays: this task honours only the method-level key.
- **Note, 2026-11-07 (M2a task 28, fix round 1).** This amends the note above where it differs:
  - Two refusals are stainlex's own and UNCONFIRMED: a quoted millisecond value such as `'60000'`, and
    a lowercase duration such as `pt60s`. Both are `Config/InvalidDuration` (Error). If Stainless
    accepts either, stainlex fails a file Stainless builds.
  - **Known limit.** A timeout above 2,147,483,647 ms (2³¹−1, about 24.8 days, for example `P30D`) is
    accepted, but Node's `setTimeout` clamps it to 1 ms, so every attempt of the TypeScript client
    times out at once. It is not refused; the controller logs it as a decision.
  - A negative `max_retries` (client or method), `initial_delay_seconds` or `max_delay_seconds` is now
    `Config/SchemaViolation` (Error) at its key (`minimum: 0`). A fractional method `max_retries` is
    still written as given, because the config reference types it as a number.
  - The two timeout keys' schema descriptions now state the format (milliseconds, or an ISO 8601
    duration of days to seconds such as `PT60S`) and give `examples: [60000, 'PT60S']`.
- **Note, 2026-11-07 (M2a task 29, contracts 7 and 8, AN-M2a rows 1, 3, 4 and 5).**
  - `client_settings.idempotency` and its `header` are honoured. The SDK model carries
    `IClientModel.idempotencyHeader` (`null` without `header`), and the TypeScript client base writes
    it as the initial value of `protected idempotencyHeader?: string`. The reference SDK declares the
    field with no value, so how an SDK with a header sets it is UNCONFIRMED.
  - A non-GET request of a client with a header sets `options.idempotencyKey ??=
    defaultIdempotencyKey()` (`stainless-node-retry-<uuid4>`) on its first attempt. The key is
    written back to the call's options, so every retry sends it. A caller's `idempotencyKey`, or the
    header given explicitly in the call's `headers`, wins.
  - `buildRequest(options, { retryCount })` takes the attempt's retry count, so a replay (protocol
    tasks 44–46) can resend the same count. Every attempt sends `X-Stainless-Retry-Count`, and
    `X-Stainless-Timeout` (the attempt's limit, `options.timeout ?? client timeout`, truncated to
    whole seconds) when that limit is above 0. The resolved limit follows M2-Q14 (D79): a method with
    no timeout of its own sends the client's `60`.
  - Header groups, later winning: the idempotency key, then the retry count and timeout, then the
    client's own group (`defaultHeaders` slot), the credentials, `defaultHeaders`, the body's, and the
    call's own. A configured default header or a caller's header of the same name therefore replaces
    a retry visibility header.
  - `uuid4` is `crypto.randomUUID()`, else an RFC 4122 v4 UUID from `crypto.getRandomValues`, else
    from `Math.random`.
  - `header` must be one HTTP header name (an RFC 9110 §5.6.2 token, `` ^[!#$%&'*+.^_`|~0-9A-Za-z-]+$ ``),
    so a value no request could send, such as `''` or `Idempotency Key`, is `Config/SchemaViolation`
    (Error) at the key (task 29 fix round 1). The key's schema description states the format.
  - `omit_stainless_headers` stays `Config/NotYetHonoured` until task 32.

**Out of scope**
- Circuit breakers, rate-limit token buckets and hedged requests. Stainless has none of these.
- Retrying streamed responses after the first byte, which is [F14](f14-streaming-and-websockets.md).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S2: https://www.stainless.com/docs/sdks/configure/client/, retrieved 2026-10-28.
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S21, S22: lithic-python `_base_client.py` and `_constants.py`, retrieved 2026-10-28.
- S23, S24: openai-node and lithic-node `src/client.ts`, retrieved 2026-10-28.
- Go timeout behaviour: https://github.com/lithic-com/lithic-go, retrieved 2026-10-28
  ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)).

**Acceptance** (conformance scenarios)
1. A mock server returns 503, 503, 200. The call succeeds after exactly 3 attempts, with injected-jitter
   delays of 0.5 s and 1.0 s at `U=0`.
2. A mock server returns 400. Exactly one attempt is made.
3. `429` with `retry-after-ms: 1500` waits 1.5 s. `retry-after: 120` is ignored, and backoff is used
   instead.
4. `500` with `x-should-retry: false` is not retried. `400` with `x-should-retry: true` is retried.
5. With `idempotency.header: Idempotency-Key`, a `POST` retried twice sends the same key on all three
   attempts, and a `GET` sends none.
6. A method with `default_request_options: {timeout: 2000}` times out at 2 s, while a sibling method
   uses 60 s.

- **Note, 2026-11-07 (M2a task 30, D68 and M2-Q14).** This amends acceptance 1 and 6 as they are
  observed:
  - **Acceptance 1 (D68).** The scenario asserts each delay **within its band**, not an exact delay at
    `U=0`: a `backoff` gap of base 500 then 1000 ms must fall in `[0.75·base − 25, base + 250]` ms,
    measured from the scripted server's arrival stamps. Exact-jitter checks stay in the runtime unit
    tests.
  - **Acceptance 6 (M2-Q14, D79).** It is observed as `cards.export`
    (`default_request_options.timeout: 2000`) ending in a `timeout` error against a 3 s header delay
    and sending `X-Stainless-Timeout: 2`, while the sibling `cards.retrieve` survives the same delay
    and sends `60`. Both run with `max_retries: 0`, so one attempt each.
  - The conformance fixture `client-core` gains `idempotency.header: Idempotency-Key` and
    `cards.export` (`GET /cards/export`). The scenarios `f12-acceptance-1` to `-4`,
    `f12-zero-retries`, `f12-connection-reset` and `f12-retry-count` (row `retries`),
    `f12-acceptance-5` and `f12-caller-key` (row `idempotency`) and `f12-acceptance-6` (row
    `timeouts`) prove acceptance 1–6 and contracts 1, 3, 7 and 8 against the TypeScript target.
  - Acceptance 3's two halves are two calls, so the `retry-after: 120` half is the call's first retry
    and its backoff base is 500 ms. Acceptance 4's `400` with `x-should-retry: true` is followed by a
    `200`, so the second call succeeds after 2 attempts.

---

**Depends on:** [F10](f10-client-and-environments.md)
**Applies:** [P2, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**Status note, 2026-11-07 (M2a task 32).** Two lines of the task 29 note above have changed.
- `omit_stainless_headers` is now honoured ([F18](f18-escape-hatches.md) contract 10): `true` drops
  `X-Stainless-Retry-Count` and `X-Stainless-Timeout` together with the platform headers.
- The retry count and timeout are no longer a group of their own. They sit in the client's own group,
  after `Accept` and `User-Agent` and before the platform headers, as in the reference SDK (AN-M2a row
  3). A configured default header or a caller's header of the same name still replaces them.

**Status note, 2026-11-07 (M2a task 32 fix round 1, ruling OD-42).** `X-Stainless-Timeout` is sent only
when the call or its method sets a timeout: a per-request `timeout`, or a method's
`default_request_options.timeout`. The client's own timeout is never sent, so a call that sets none
sends no header. This replaces the task 29 note's resolved limit (`options.timeout ?? client timeout`,
read from D79 / M2-Q14).
- The evidence is a recorded wire request of the reference SDK (AN 0.85.0): a call that set no timeout
  carried no `X-Stainless-Timeout`. Its `buildHeaders` reads the call's own options (`client.ts:939`),
  not the copy that `client.ts:937` fills with the client's timeout.
- M2-Q14 still holds for the time limit itself: the sibling method waits the client's 60 s. Only the
  header changed. `f12-acceptance-6` now expects no header on that call.

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 6 pass as the conformance scenarios `f12-acceptance-1` to `-6` (`retries`, `idempotency` and `timeouts` rows), in the M2b and M2c proof runs. Nothing the page owns is open.

**Note 2026-11-22** (M5c Go task 458, contracts 7 and 9). A Go client with `client_settings.idempotency.header` gives every request but a `GET` that has no such header `stainless-go-retry-<uuid4>`, set where the request is built, so it is made once per call, kept by every retry, and carried by the OAuth token request too; a header the caller sets is never replaced. The `go` is the runtime's language token (H internal/requestconfig/requestconfig.go:71@8dd4897). No pinned Go SDK shows a client-made key (UNCONFIRMED, as is the prefix); no public name is added. See [Go output observed, part 8](../03-stainless-reference/go-output-observed-v1-8.md).

**Note 2026-12-04** (fix of the `f20-acceptance-2` load flake). This amends the D68 note's "measured from the scripted server's arrival stamps". A gap now runs from the server's answer to the earlier request (stamped in the same step as the answer's first write, or the connection's reset or end) to the later request's arrival stamp, and it passes only inside D68's exact band, `[0.75·base − 25, base + 250]` for `backoff`. The failures seen under load are consistent with the runner's event loop, which hosts every scripted server, being blocked while a request arrived: stalls of 100 to 523 ms were measured beside each driver spawn (`uv_spawn` runs on the loop), and `spawnSync('taskkill')` on the stop paths blocks it too. The server therefore also records the earliest the request's head can have arrived, its loop turn before the stamping one, but only as a detector, never to widen the band. When a gap is over the upper edge and that arrival window reaches back inside the band, the gap is inconclusive: the scenario is run again, up to 2 re-runs, and only an attempt measured inside the exact band passes. When every attempt is still stall-affected, the scenario fails with "inconclusive: an event-loop stall of N ms covered the retry's arrival". Re-runs are counted on the result (`rerunCount`) and printed on its verdict line. So a doubled delay, a missing jitter floor and a delay that never doubles can never pass: without a stall they fail on the first attempt, and under one they are re-run and at worst fail as inconclusive. This is stainlex's own measurement rule, not Stainless behaviour; the backoff formula itself is contract 5.

**Note 2026-12-26** (contracts 3 and 6, the scenario `f12-method-timeout-retried`). Go does not retry an attempt that timed out: the call ends in the timeout error at the first one. TypeScript and Python retry it. The difference was found on 2026-12-26 and is ruled to stay, for the CLI too, which does as its Go SDK does.
