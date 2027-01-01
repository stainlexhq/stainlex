---
id: F20
title: Target contract and conformance suite
status: built
area: target
phase: 1
depends_on: [F3, F4, F10, F11, F12, F13, F14, F15, F16, F17, F18, F19]
stainless_keys: [targets, "targets.*.skip"]
---

# F20 — Target contract and conformance suite

**Area: target · Phase 1 · Stainless parity: full, with a declared divergence policy**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature defines the **target contract**: the runtime behaviours that every SDK target writer
must implement identically, whatever the language ([P7](../01-principles/principles.md)). It also
defines the **conformance suite**, a set of shared, language-neutral scenarios that every SDK target
runs to prove it meets the contract. No SDK target ships until it passes the suite. The suite also
records, per target, the places where Stainless's own SDKs behaved differently, so that a migrated SDK
keeps the behaviour its users already rely on ([P2](../01-principles/principles.md)).

**Must do**
- **`targets` map.** Each key under `targets` enables one target: `typescript`, `python`, `go`, `java`,
  `kotlin`, `ruby`, `php`, `csharp`, `terraform`, `cli`, `openapi` or `sql`.
  - `node` is read as `typescript` and raises `Migration/DeprecatedTarget` (Warning). Setting both is Fatal.
    Owned by [F21](f21-typescript.md).
  - An unknown target name raises `Config/UndocumentedKey` as an **Error** ([D18](../06-decisions/decision-log.md)) naming the key, and no output is
    produced for it ([P1](../01-principles/principles.md), [F2](f02-config-file.md)).
  - Enabling a target whose writer has not shipped yet raises `Config/NotYetHonoured` as a
    **Warning** naming the owning feature and phase. That target is skipped and every other target
    still builds. It never silently produces no output
    ([key mapping — targets](../04-migration/key-mapping-targets.md)).
  - `targets.<name>.skip: true` keeps the target's config valid but emits nothing for it.
  - A generated target's writer lists every shape of the SDK model it cannot write yet. Each one is
    `Unsupported/NotYetWritten` (**Error**), raised right after the SDK model is built, so `lint` and
    `build` report the same findings. Each names the target and the feature and milestone that write
    the shape, and is located at its spec node. That target is not written and is reported as failed;
    every other target still builds. A model field is either written or listed, never silently
    dropped ([P1](../01-principles/principles.md), M1 design §3C).
  - Target dependencies are checked up front: `terraform` and `cli` need `go`, and `sql` needs `python`.
    A missing dependency is an Error.
- **The contract is behaviour, not shape.** Two layers are kept apart.
  - **Behaviour** is what can be observed on the wire or by the caller's control flow: which requests are
    sent, with which headers and bodies; when they are retried and after what delay; when a call times
    out; how pages are followed; how streams end; which status maps to which error *kind*; and how
    webhooks are verified. This is identical in every SDK target.
  - **Shape** is the idiomatic surface: names, casing, sync or async, builders or keyword arguments,
    iterators or channels. This follows each language ([P4](../01-principles/principles.md)) and is
    specified on each target page.
- **Contract clauses.** Each clause is specified in detail by its runtime feature. The contract binds
  every target writer to that specification:

| Clause | Contract (defaults as numbers) | Specified in |
|---|---|---|
| Client and environments | Options from constructor, then environment variable, then default. First environment is the default. `*_BASE_URL` overrides. | [F10](f10-client-and-environments.md) |
| Authentication | Each security scheme becomes client options. Credentials are applied per request, or per endpoint under per-endpoint security. OAuth2 client credentials fetch, cache and refresh a token. | [F11](f11-authentication.md) |
| Retries | 2 retries (3 attempts). Retry connection errors, timeouts, 408, 409, 429 and ≥500. `x-should-retry` overrides. Honour `retry-after-ms`, then `retry-after`, when 0–60 s. Otherwise exponential from 0.5 s, capped at 8 s, with up to 25 % downward jitter. | [F12](f12-retries-timeouts-idempotency.md) |
| Timeouts | 60 s per attempt by default, configurable on the client and per call. A timeout is retried. | [F12](f12-retries-timeouts-idempotency.md) |
| Idempotency | When configured, one key per logical call, stable across its retries, sent on non-GET requests. | [F12](f12-retries-timeouts-idempotency.md) |
| Pagination | Auto-iteration across pages plus manual next-page access, for every scheme type. | [F13](f13-pagination.md) |
| Streaming | SSE and JSONL decoding. `streaming.on_event` handlers in order, first match wins. Closing a stream releases the connection. | [F14](f14-streaming-and-websockets.md) |
| Uploads and binary | Multipart encoding including arrays; binary responses delivered unparsed. | [F15](f15-file-uploads.md) |
| Errors | Connection error, timeout error and status error kinds. Status maps to 400, 401, 403, 404, 409, 422, 429, ≥500, other. A request id is exposed. | [F16](f16-errors.md) |
| Webhooks | Standard Webhooks HMAC-SHA256 verification, timestamp tolerance, `whsec_` prefix, typed unwrap. | [F17](f17-webhooks.md) |
| Escape hatches | Raw response, undocumented endpoint and parameter, extra headers/query/body, custom HTTP client, logging via `<PREFIX>_LOG`, platform headers unless omitted. | [F18](f18-escape-hatches.md) |
| Serialisation | Query `nested_format`/`array_format`, multipart `array_format`, explicit null vs omitted, unknown fields preserved, open enums. | [F19](f19-serialisation-and-presence.md) |

- **The conformance suite.**
  - **Scenarios are data, not code.** Each scenario is one file holding a small fixture spec and
    config, a scripted sequence of server responses, the calls to make, and the expected outcome: the
    request log (method, path, query, headers, body) plus the result or error kind.
  - **One scripted server.** A deterministic HTTP server replays the scripted responses and records
    every request. It is separate from the spec-driven mock server of
    [F35](f35-tests-and-mock-server.md), because conformance needs exact failure injection (connection
    reset, delay, malformed SSE) that a spec mock cannot express.
  - **One thin driver per target.** Each SDK target generates the fixture SDK and a small adapter that
    maps a scenario's calls onto that SDK's idiomatic API. Only the adapter is language-specific; the
    scenarios and their expectations are shared.
  - **Time is measured, not slept.** Backoff is checked from the server's request timestamps, within the
    jitter band. A scenario never depends on wall-clock sleeps for correctness.
  - **Coverage.** Every row of the contract table has at least one scenario. Every documented error
    status, pagination type, streaming handler action and serialisation format has its own scenario.
  - **Running it.** `stainlex conformance --target <name>` ([F42](f42-stainlex-cli.md)) runs the suite
    locally and in CI with no network access beyond localhost ([P8](../01-principles/principles.md)).
- **Divergence policy (proposal).** Stainless's own SDKs did not all behave identically. A migrated SDK
  must keep what its users rely on ([P2](../01-principles/principles.md)), changes to defaults go
  behind editions ([P9](../01-principles/principles.md)), and the contract says identical
  ([P7](../01-principles/principles.md)). These pull against each other, so the rule is:
  1. **Every known Stainless divergence is listed** in the table below, with its source.
  2. **Under every Stainless-defined edition of a target** (for example `go.2025-10-08` through
     `go.2026-04-15`; a migrated config with no edition gets the oldest, [F3](f03-editions.md)), the
     target writer reproduces the Stainless behaviour. The conformance suite accepts it as a declared
     exception for that target under those editions only.
  3. **A stainlex-defined target edition**, dated after every Stainless edition of that target, switches
     the target to the contract behaviour. Its edition notes list each change ([F3](f03-editions.md)).
  4. **Bugs are not divergences.** Behaviour that contradicts the SDK's own README or is plainly wrong
     (an inverted date calculation, for example) is fixed in every edition. It is recorded as a `fix`
     in the changelog ([F38](f38-versioning-and-release.md)).
  5. **Shape differences are not divergences.** An idiomatic difference, such as Go returning one error
     type with a status code rather than a class per status, satisfies the contract if the error *kind*
     and status are reachable.

  Parity is judged at public-surface level ([D15](../06-decisions/decision-log.md)), and this divergence policy is decided as
  [D17](../06-decisions/decision-log.md); C# retries timeouts.

**Known Stainless divergences** (sources in [raw 06 §1](../99-method/raw/06-spec-targets-workflow-research.md))

| Target | Divergence from the contract | Class | Behaviour under Stainless-defined editions |
|---|---|---|---|
| Ruby | 409 is not retried | divergence | not retried |
| Ruby | First backoff is 0 s (quadratic formula `0.5·n²`) | divergence | reproduced |
| Go | No default timeout; the caller's `context` deadline governs | divergence | reproduced; the stainlex-defined `go.2027-01-01` adds it |
| Go | `Retry-After` has no upper bound in the reproduced vintage (H and O honour any value, floored at 0; K caps it below one minute, the contract's 60 s) | divergence | reproduced; the Go scenario waits the 61 s it is sent (evidence: [F23](f23-go.md) retry values, `H requestconfig.go:273-326, :363-366@8dd4897`, `O :369-370@f279718`, `K :363@4b86a0d`) |
| Go | No logger and no log level: the observed Go output has no `logLevel`/`logger` option (observed absence; the debug-log middleware in `option/middleware.go` is not a logger option, and what it prints is UNCONFIRMED) | divergence | reproduced; the F18 logging scenarios expect no log line (evidence: [F18](f18-escape-hatches.md) options table, `<PREFIX>_LOG` UNCONFIRMED for Go; [Go output observed, part 2](../03-stainless-reference/go-output-observed-v1-2.md) `option/middleware.go`) |
| Python | A method's `default_request_options.timeout` applies only while the client's own timeout is the default, so a constructor or `copy` timeout beats it (contract 2 has the method win) | divergence | reproduced (evidence: `A resources/completions.py:387-388@40155da`; [F22 client-core notes](f22-python-client-core.md)) |
| Python | The idempotency retry key is `stainless-python-retry-<uuid4>`, not the Node prefix | divergence | reproduced; the idempotency scenario expects the Python prefix (evidence: `O _base_client.py:811@b90fe1f`, `I :807@12b6674`, `L :812@a345491`, `A :839`, `OA :866`) |
| Python | No `log_level` client option: the level is the logger's, set by `<PREFIX>_LOG`, and a request is logged as `Sending HTTP Request: <method> <url>` | divergence | reproduced; the F18 logging scenarios expect that line and the same absences, the query-key scenario with its key redacted in the URL as `api_key=***` (task 415's ruling: `***` stands, UNCONFIRMED), and the conformance driver sets the logger level for `log_level` (evidence: `O _utils/_logs.py:17-25, _base_client.py:1003@b90fe1f`, `L _base_client.py:1004@a345491`) |
| Python | A status error's message is `Error code: <status> - <body>` (the body as Python prints it), the body text, or `Error code: <status>`; and it has no request ID (M7 parity round 3) | divergence | reproduced; `f16-acceptance-2` and `f16-message-forms` expect the Python messages, and `f16-acceptance-2` compares no request ID (evidence: `O _base_client.py:413-422@b90fe1f`, I and L the same, `P _base_client.py:428-437`; no request ID in O, lithic, I, L and H, A and P reading different headers, UNCONFIRMED whether theirs is customer code; [F22 conformance gate](f22-python-conformance.md), [F22 surface notes](f22-python-surface-2.md)) |
| Python | The read timeout is sent as `x-stainless-read-timeout` on every call (the call's own, else the client's 60), and no `x-stainless-timeout` | divergence | reproduced (evidence: `O _base_client.py:452-457@b90fe1f`, `O _constants.py:9`) |
| Python | A `None` query value or form field is left out, not sent as `key=` or refused | divergence | reproduced (evidence: `O _qs.py:115-127@b90fe1f`, I, L and A the same; `O _base_client.py:531,585-591`) |
| Python | A form's fields are sent before its files | divergence | reproduced (evidence: `O _base_client.py:518-531@b90fe1f`; httpx 0.28.1 `_multipart.py:244-256`) |
| Python | `x-stainless-lang` is `python` | divergence | reproduced (evidence: `O _base_client.py:2061@b90fe1f`) |
| PHP | Timeout is declared but enforced only by the PSR-18 transport | divergence | reproduced, documented |
| PHP (older output) | Connection errors not retried; `retry-after` HTTP-date sign inverted | **bug** | fixed |
| C# | Whether a timeout is retried varied by generator vintage | divergence, **UNCONFIRMED** which is canonical | contract (retried) — an exception to rule 2, **pending decision**, because no single Stainless behaviour exists to reproduce |
| Kotlin | The async client exposes no streaming methods | divergence | reproduced; the stainlex-defined edition adds them |
| Go, Java, Kotlin, C# | No dedicated 409 error class | shape | allowed (status reachable) |

**Stainless behaviour honoured**
- The contract defaults (2 retries, 0.5 s initial delay, 8 s cap, 60 s timeout, retryable statuses,
  `x-should-retry`, `Retry-After` bounds) come from
  [client settings](https://www.stainless.com/docs/sdks/configure/client/) and the SDK READMEs inventoried in
  [raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md). Reference:
  [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md).
- `targets` and `targets.*.skip` come from the
  [config reference](https://www.stainless.com/docs/reference/config/). Reference:
  [config reference](../03-stainless-reference/config-reference.md).
- Stainless had no published conformance suite. Its cross-language consistency is inferred from its
  identical documented defaults ([P7](../01-principles/principles.md)).

**Beyond Stainless**
- A public, runnable conformance suite. A third-party target writer can prove itself against it.

**Out of scope**
- The detailed behaviour of each clause, which is owned by [F10](f10-client-and-environments.md)–[F19](f19-serialisation-and-presence.md).
- Generated per-endpoint tests against a spec mock, which is [F35](f35-tests-and-mock-server.md).
- Non-SDK targets (Terraform, CLI, MCP, OpenAPI, SQL). They inherit the contract through the SDK they
  wrap and are not run against the suite directly.

**Evidence**
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/configure/client/, retrieved 2026-10-28.
- Divergence sources, each retrieved 2026-10-28: https://github.com/Increase/increase-ruby (Ruby retry and
  backoff), https://github.com/dodopayments/dodopayments-php and
  https://github.com/anthropics/anthropic-sdk-php (PHP timeout and retry), https://github.com/lithic-com/lithic-go
  (Go timeout), https://github.com/trycourier/courier-csharp (C# timeout), https://github.com/lithic-com/lithic-kotlin,
  https://github.com/dedalus-labs/dedalus-kotlin (Kotlin async streaming). Notes in
  [raw 06](../99-method/raw/06-spec-targets-workflow-research.md).

**Acceptance**
1. Every contract row has at least one scenario, and `stainlex conformance --target typescript` passes
   with no network access beyond localhost.
2. A scenario scripting `503, 503, 200` produces exactly three requests, carrying the same idempotency
   key and `x-stainless-retry-count` of 0, 1 and 2, with gaps inside the 0.5 s and 1 s jitter bands.
3. A scenario scripting `409` then `200` passes for every target under the contract, and passes for Ruby
   under its Stainless-defined editions (today only `ruby.2025-10-08`) only because the divergence
   table declares it.
4. A Go SDK pinned to `go.2026-04-15` keeps having no default timeout; only the stainlex-defined Go
   edition introduces the 60 s default.
5. Adding a scenario changes no target's driver code except its adapter, when a new call shape is needed.
6. A config with `targets: {typescript: {...}, kotlin: {...}}` before F25 ships builds the TypeScript
   SDK and reports `Config/NotYetHonoured` (Warning) naming F25 and phase 4. No Kotlin output is written.

**Status note, 2026-11-07 (M2b close, part 1 of task 86).** Built and merged on the M2b branch at `ecb537d`: `targets.*.skip` honoured
on every target with `Config/TargetDependencyMissing` (task 82, acceptance 6 met by `f20-acceptance-6`), the
`stainlex conformance` command with the row audit (task 83, MB-14) and the `--runtime` matrix runner (task 84). The
scan of 2026-11-07 finds scenarios under ten of the twelve rows; `authentication` and `pagination` arrive with M2a
protocol tasks 46 and 55 at the second M2a merge, so acceptance 1 is not yet met. Still owed:
- Acceptance 2 (`503, 503, 200` retry scenario) and acceptance 5 (the audit assertions, with `IConformanceDirectories`):
  task 85.
- An undocumented key inside a skipped target with no writer (`targets.python.optoins`) raises nothing, which breaks
  P1: owner task 85, with a red-first test (OD-40).
- `f20-acceptance-6` should also assert the Kotlin warning's key path `targets.kotlin` and no Error: task 85.
- The runtime matrix above covered 2 of 12 rows; rerun it on Node 22.23.4 and Bun 1.2.19, and record the Node 18 and
  Deno gaps: task 87.
- The index status stays `specified` until task 87's proof run; part 2 of task 86 flips it.

**Note, 2026-12-26 (R88).** A target whose dependency the config does not enable gets the Error `Config/TargetDependencyMissing`
and nothing else: it is not inspected until the dependency is there. A dependency that is there and refused blocks it as
before, with the reason.

---

**Depends on:** [F3](f03-editions.md), [F4](f04-diagnostics.md), [F10](f10-client-and-environments.md),
[F11](f11-authentication.md), [F12](f12-retries-timeouts-idempotency.md), [F13](f13-pagination.md),
[F14](f14-streaming-and-websockets.md), [F15](f15-file-uploads.md), [F16](f16-errors.md),
[F17](f17-webhooks.md), [F18](f18-escape-hatches.md), [F19](f19-serialisation-and-presence.md)
**Applies:** [P2, P4, P7, P8, P9](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**Status note, 2026-11-07 (M2a harness task 19).** The minimal conformance harness is built: the scenario
format and loader, the scripted localhost server, the TypeScript driver, core's `runConformance`, the `basic`
fixture and the smoke scenario `harness/harness-smoke-1`, run by `test/e2e/m2a-conformance.e2e.spec.ts`
([M2a harness plan](../07-implementation/phase-1/m2a-harness-plan-v1.md)). The acceptance criteria above are
not yet met; they are checked in M2b, when the feature plans' scenarios cover every contract row.

**Status note, 2026-11-07 (M2b task 84, MB-15, D72).** `stainlex conformance --target typescript --runtime
<executable>` runs the conformance driver on another JS runtime; the report names it as `<name> <--version
output>` (the form is UNCONFIRMED). The runner never gates: it records, and a runtime failure is a note here.
Matrix, all 15 scenarios that exist today, run unfiltered:

| Runtime | Passed | Failed | Cause of each failure |
|---|---|---|---|
| Node 22.23.4 | 15/15 | 0 | none |
| Bun 1.2.19 | 15/15 | 0 | none |
| Node 18 | not run | not run | gap until M3 (D72): not installed |
| Deno | not run | not run | gap until M3 (D72): not installed |

Both runs exit `1` and print `UNCOVERED` for ten rows (`client`, `authentication`, `retries`, `timeouts`,
`idempotency`, `pagination`, `streaming`, `uploads`, `errors`, `webhooks`): their scenarios are authored by the
M2b feature tasks, so the row audit is expected red until then. That is not a runtime failure. The driver
compile still uses stainlex's own Node; only the driver run moves to the given executable.

**Status note, 2026-11-07 (M2b task 85).** Acceptance 2, 5 and 6 pass; acceptance 1 is asserted.
- **Acceptance 2** is the scenario `retries/f20-acceptance-2` (`client-core`). It is a `POST`, because the fixture
  sends no idempotency key on a `GET`. It checks three requests, one idempotency key, retry counts `0`, `1`, `2`,
  and backoff gaps of 0.5 s and 1 s.
- **Acceptance 5** is `conformance-runner.acceptance.spec.ts`. `createStainlexCore` takes an optional
  `conformanceDirectories` (`IConformanceDirectories`), defaulting to the package's own folders. The spec runs
  one new scenario, on `basic` in `await` mode, from a temporary scenarios directory with the driver unchanged.
- **Acceptance 6** also asserts that no Error or Fatal is raised beside the Kotlin warning.
- **Acceptance 1.** The e2e entry runs unfiltered and asserts that every contract row has a passing scenario.
  It also checks that every documented item has its own (ten statuses, five handler actions, four query
  formats, two multipart formats, eight pagination kinds). Both stay red until the second M2a merge brings the
  `authentication` and `pagination` rows (protocol tasks 46 and 55).
- The skipped-target undocumented key (OD-40 item 1) was already fixed by `8638c2f`. Its test was re-proved to
  bite.

**Status note, 2026-11-07 (M2b task 87, the proof run).** Run on branch `m2b-lane-c-87`, from `095fd58` and both
M2a merges (`283983c`, `40831a7`), on Node 24.16.0. The final figures are at `e66d194`, which adds the Bun fix below.
- `pnpm harness && pnpm lint && pnpm typecheck && pnpm build`: exit 0. These, the unit run and e2e are the parts of
  `pnpm check`, run one at a time.
- Unit and unit-process (`--maxWorkers=2`): 234 files, 3,106 tests passed (3,105 at `095fd58`, plus the Bun test).
- e2e: 4 files, 144 tests passed. `m2a-conformance` has 122 of them, Task 85's coverage assertions included.
- Parity, unfiltered, so `build.adapted` is included: **39 passed, 3 skipped**. That is M2a's 43/3 less the four
  refusals retired by tasks 69 and 73, and the second M2a merge did not change it. Passed: 19 M0 (with
  `build.adapted`), 6 M1, 3 M2a, 4 M2b, four expected failures (2 M2, 2 M3, `wire.models.list.page-result` among
  them), 2 workspace and 1 adaptations. Skipped: `request-id`, `auth-headers` and `api-headers`, which need the real
  config.
- `python tools/verify-wiki.py`: PASS.
- **Acceptance 1 is met.** `stainlex conformance --target typescript` exits 0 with 117 passed, 0 failed and rows
  covered 12/12. `retries/f20-acceptance-2` and `streaming/f14-acceptance-5` pass.
- The runtime matrix replaces the 15-scenario table above. It never gates.

| Runtime | Passed | Failed | Cause of each failure |
|---|---|---|---|
| Node 24.16.0 (default) | 117/117 | 0 | none |
| Node 22.23.4 | 117/117 | 0 | none, before and after the fix |
| Bun 1.2.19, first run | 112/117 | 5 | see the two causes below |
| Bun 1.2.19, at `e66d194` | 116/117 | 1 | `uploads/f15-acceptance-5`, as below |
| Node 18, Deno | not run | not run | gap until M3 (D72): not installed |

- Four websocket scenarios failed on Bun: `f14-acceptance-5`, `f14-websocket-exchange`, `f14-websocket-header-key`
  and `f14-websocket-no-reconnect-1000`. Bun's built-in `ws` passes the close reason as a string, which a probe
  confirmed, and `decoder.decode` threw. Fixed in the runtime's `internal/ws/node-socket.ts` by `e66d194`, red
  test first. All 20 streaming scenarios then pass on Bun and on Node 24.
- `uploads/f15-acceptance-5`, the 32 MiB download, times out after 60 s on Bun, and also when run alone. Only the
  first 64 KiB chunk reaches `download.bin`. A bare Bun `fetch` with `pipeline` against a server that holds back
  after 1 MiB writes the whole 1 MiB, with or without `content-length`, so the stall is somewhere in the SDK and
  driver path. Its cause is not found, and the fix is not small. Owner: the M3 runtime-matrix work (D72).
- The `internal/oauth.ts` exclusion is on the `tokenUrl` condition (`isClientCredentialsScheme`), as amendment 6
  asks.

**Status note, 2026-11-07 (M2b close, part 2 of task 86).** The index status moves from `specified` to
`in-progress`. Acceptance 1, 2, 5 and 6 pass in the task 87 proof run; the task 87 report records no evidence for
acceptance 3 and 4, so they are not claimed here. Still owed: an enabled target with no writer whose inner
undocumented keys go unreported (owner M3, F20; the skipped-target case of OD-40 is fixed), and the Bun
`uploads/f15-acceptance-5` stall above (owner M3, D72). **Benchmark:** M2b's benchmark (Task 88) is deferred to the
combined M2c run (OD-48), so the "at most 100 refused methods" bound is checked once, on the M2c-era tip. Owners are
in [M2b close: pending work](../05-roadmap/pending-work-m2b-close.md).

**Status note, 2026-11-10 (M3 task 230, [D86](../06-decisions/decision-log-phase-1-m2.md)).** Two changes.
- **No-writer typo (P1).** An enabled target with no writer still raises its one `Config/NotYetHonoured` Warning, and
  its block is now walked: an unknown key inside it, such as `targets.python.optoins`, raises `Config/UndocumentedKey`
  with `Did you mean targets.python.options?`. A documented key inside it raises nothing more, so a valid config such as
  `kotlin-target.yml` gains no Warning. Asserted in `unhonoured-key-report.service.spec.ts`.
- **Acceptance 3 reworded** to "TypeScript in phase 1, each target as its writer lands". It is met for TypeScript by
  the scenario `retries/f20-acceptance-3` (`client-core`, `409` then `200`: two requests, one idempotency key,
  retry counts `0` and `1`, one backoff gap of 0.5 s). The Ruby divergence clause is exercised once the Ruby writer
  lands (F23 and the later target features), so it is not claimed here.
- **Acceptance 4 is re-owned to F23 (phase 2).** The Go timeout default needs the Go writer, which is phase 2; it is
  not claimed in phase 1.

**Status note, 2026-11-10 (M3 task 240, CI run 4; D72, D86): settled, `in-progress` with one open criterion.** CI run 4 (`42812253607`, commit `bd40f833`, ubuntu, all jobs green) printed the runtime matrix (`gates-lane-h/ci4-runtime-matrix.log`, 120 scenarios per runtime): Node 24.22.2 120/120, Node 22.23.4 120/120, Bun 1.4.4 120/120, Node 18.20.8 112/120, Deno 2.9.8 0/120. None is skipped.
- **Acceptance 1, 2, 3 (TypeScript), 5 and 6 are met.** `stainlex conformance --target typescript` passes and the matrix's Node 24 run is 120/120 (CI run 4); the scenarios `retries/f20-acceptance-2` and `-3`, `conformance-runner.acceptance.spec.ts` (5) and the Kotlin warning case (6) are cited in the notes above.
- **Acceptance 4 stays open, owner F23 (phase 2)** ([D86](../06-decisions/decision-log-phase-1-m2.md), task 230). It is the page's `open_in_later_phase` entry.
- **The Bun stall is closed.** `uploads/f15-acceptance-5` passes on Bun 1.4.4; the 60 s stall of the task 87 proof run did not recur (cause never found).
- **The matrix gaps belong to the TypeScript target, [F21](f21-typescript-status.md) acceptance 1 (phase 2),** not to the contract: Node 18 (no global `File` or `WebSocket`, 8 scenarios) and Deno (driver module resolution, all 120). Every contract row passes on Node 24, Node 22 and Bun.
- The "enabled writerless target whose inner typos go unreported" item (owner M3) was built by task 230.

**Dated updates of 2026-11-11 and 2026-11-13** (behaviours a writer does not write yet, ON-25; per-target exceptions, five outcomes and divergence selection; driver port v2, the fixture overlay and the variants), in their own page: [F20 notes](f20-target-contract-notes.md).

**Status note, 2026-12-05 (M5b task 470): acceptance 4 met for Go, with its second half re-owned to F3.**
- **No Go edition writes a default timeout.** `packages/targets/go/src/services/go-edition.acceptance.spec.ts`
  (`f20-acceptance-4 (go editions)`) builds `client-core` under `go.2025-10-08`, `go.2026-2-3`, `go.2026-03-10` and
  `go.2026-04-15`, on both Go surfaces, and the only `option.WithRequestTimeout` written is `cards.export`'s own
  configured 2000 ms, never in `client.go`, whose `DefaultClientOptions` holds no timeout at all. The client's 60 s contract default is not written.
  The writer's output does not vary by edition today, so the four-edition loop guards against a future edition-dependent
  default timeout rather than proving a present difference.
- **The per-method timeout is unchanged for Go.** `timeouts/f12-acceptance-6` passes on v2 and v1 in the Go conformance
  gate (`m5-go-conformance.e2e.spec.ts`): the 2000 ms method timeout fires, and `cards.retrieve` survives and sends no
  `x-stainless-timeout`.
- **Not claimed:** that only a stainlex-defined Go edition introduces the 60 s default. That needs the stainlex edition
  that F3 owns (M5 design, decision 5).

**Status note, 2026-12-08 (M7 close, [D114](../06-decisions/decision-log-phase-2-close.md)).** By the user's decision of 2026-12-06 (triage B-1), acceptance 4's second half, that only the stainlex-defined Go edition introduces the 60 s default, is owned by phase 3, as M5 design decision 5 proposed. The first half stays met. The page stays `in-progress`, with every open entry owned by phase 3.

**Note, 2026-12-23 (M18 task 1355, H-3 (c); maintainer rulings Q1–Q4).** Python and Go conformance now run from the
npm package. This supersedes design 3 §9.5's "`tools/seeds/*.json` ship in the tarball": no seeds ship (ruling Q4).
- **Checkout or package.** A driver builds offline from the seeded caches only when its repository root holds the
  seed file and every cache the driver needs:
  - Python: `.cache/uv-python` and `.cache/wheelhouse`;
  - Go: `.cache/gomod`.

  Any other tree, including a checkout that seeded only some caches, builds the way the package does (fix round 1).
- **Python from the package** (Q1). The runner asks `PythonCheckEnvironmentService.prepareConformance` for a venv in
  `<cache>/python-conformance/<key>`, using the same lock, marker and link code as the check environment. The key
  covers the runtime leg's Python, its requirements, the SDK's `pyproject.toml` and its `requirements-dev.lock`.
  The venv is installed online once (fix round 1):
  - **Interpreter.** It is the newest stable CPython of the leg's minor that `uv python list` reports, preferring an
    installed one, otherwise one uv downloads (Q2). It is never a pre-release: an installed `3.14.0rc1` cannot
    define a pydantic model.
  - **Packages.** The SDK's dependencies are installed with the SDK's `requirements-dev.lock` as constraints, so the
    versions are the lock's, as in a checkout. A leg on the other Pydantic major replaces the lock's `pydantic`
    pin with its own requirement.
  - **Per fixture.** Each fixture gets its own offline `.venv` over the shared venv. Its `.pth` adds the shared
    packages and links the fixture SDK's `src`.

  The driver reaches all this through the port hook `IConformanceDriver.resolveCachedEnvironment`.
- **Go from the package** (Q2). The compile uses the user's `GOPROXY`, `GOSUMDB` and module cache, adding only
  `-mod=mod` to the user's own `GOFLAGS` (fix round 2) and `GOWORK=off`, so checksums are still verified.
- **`conformance --offline`** (Q3). A cold cache exits `2` with `conformanceSeedMissing`, reworded. Python detects it
  from the missing marker. Go detects it with a cache probe run before the compile, with `GOPROXY=off`. The probe
  is `go list -deps .`, not the ruling's `go mod download`: verified locally, `go mod download all` passed on a
  cache that the SDK's own checks had warmed, while the compile still needed `pretty@v1.2.0`, which `gjson`
  requires. `go list` loads the same module graph as the compile. Only a probe failure that says a module is
  missing (`module lookup disabled by GOPROXY=off`) is a cold cache; any other failure is a fixture build failure
  (fix round 2).

**Note, 2026-12-23 (M18 task 1313, review M2).** `build --skip-unsupported` cascades a skipped model to the methods and models that name it, but not to webhook-unwrap or WebSocket event types: a written one that names a skipped model is refused again, and since that refusal belongs to no method, model or pagination scheme, the target blocks instead of cascading.

**Note, 2026-12-23 (M18 task 1368).** A target writes a model's, an inline object's and a params object's fields in the SDK model's order, which follows Stainless's sort unless `settings.sort_schema_properties: false` ([F7](f07-models-and-naming.md) update of that date); no target sorts them again on its own. For TypeScript this reorders interface members and the generated tests' arguments; member order is not part of the call surface, so it is not a breaking change.

**Note, 2026-12-24 (M18 net effect).** M18 (Python and Go gaps): each target keeps one refusal registry and every refusal comes from a row (task 1312), the support matrix is generated from those registries and speaks to users (1370, R57), the SDK model carries one field order (1368) and the resolved repository with its slug, so no target imports config (R56), and Python and Go conformance run from the npm package (1355). See the [M18 proof page](../07-implementation/phase-3/m18-python-go-gaps-proof-v1.md).

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 1 open entry in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.

**Note, 2026-12-25 (D129, D168).** Acceptance 4, second half (a stainlex Go edition introduces the 60 s default; D114): its owner is `phase 4`, as the open-entry list says. D129's carry-over table moves it with the Studio, and D168 applies that table unchanged.

**Note, 2027-01-01 (acceptance 4, second half; [D114](../06-decisions/decision-log-phase-2-close.md)): built.** `go.2027-01-01`, the first edition stainlex defines ([F3](f03-editions.md)), is the only Go edition with a default timeout; the entry leaves `open_in_later_phase`.
- **What is written.** `DefaultClientOptions` starts with `requestconfig.WithDefaultRequestTimeout()`, whose runtime file
  (`internal/requestconfig/defaulttimeout.go`) ships under this edition only. The value is the client's timeout of
  [F12](f12-retries-timeouts-idempotency.md): `client_settings.default_timeout`, else 60 s. The README says so.
- **Streams are left out.** Go's request timeout runs until the response body is closed, so 60 s would end a longer stream. A
  call whose body the caller reads (a stream, a raw `*http.Response`) gets no default, and keeps the 10-minute limit on headers.
- **The wait before a retry is not limited.** The reproduced runtime counts that wait against the attempt's timeout, so a
  `Retry-After` of a minute would end in a timeout under a 60 s default. `f12-acceptance-3` under this edition showed it.
  This edition waits on the caller's context instead. The older editions keep the reproduced line.
- **Who wins.** A client's, a method's or a call's `WithRequestTimeout` replaces the default, and `0` removes it.
- **What stays different from the contract.** Go sends `X-Stainless-Timeout` for any timeout, so for this one too
  (`f12-acceptance-6` records it), and doesn't retry an attempt that timed out (F12, 2026-12-26). The other recorded Go
  divergences hold under this edition too, so the 18 scenarios that list Go's editions list it.
- **Tests.** `go-edition.acceptance.spec.ts` (`f20-acceptance-4`: no timeout under Stainless's four; only `client.go`,
  `requestconfig.go` and the new runtime file differ under stainlex's; none with the opt-out), `go-readme-example.service.spec.ts` (the README) and
  `go-default-timeout.process.spec.ts` (a Go program on both surfaces).
- **The suite under this edition** (local, 2027-01-01, the edition written into every fixture for the run): v2, 92 of 92
  written scenarios (18 recorded divergences, and `f12-acceptance-6`); v1, the client, errors, escape hatches, retries and timeouts
  scenarios, 35 of 35. The shipped fixtures name no Go edition, so CI runs the suite under the oldest.

**Note, 2027-01-01: `built`.** Acceptance 1, 2, 3, 5 and 6 are met since the M3 close, for each target whose writer has landed, and acceptance 4 with the note above. Nothing that this page owns is open.
