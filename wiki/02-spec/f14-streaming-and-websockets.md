---
id: F14
title: Streaming (SSE / JSONL) and WebSockets
status: built
area: runtime
phase: 1
depends_on: [F6, F7, F10, F12, F16]
stainless_keys: [streaming, streaming.on_event, "streaming.on_event[].kind", "streaming.on_event[].handle", "streaming.on_event[].event_type", "streaming.on_event[].data_starts_with", "streaming.on_event[].error_property", "resources.*.methods.*.streaming", "resources.*.methods.*.streaming.type", "resources.*.methods.*.streaming.param_discriminator", "resources.*.methods.*.streaming.params_type_name", "resources.*.methods.*.streaming.method_name", "resources.*.methods.*.streaming.stream_event_model", "resources.*.methods.*.streaming.synthesize_event_and_data_properties", "resources.*.methods.*.streaming.skip", "resources.*.methods.*.path", "resources.*.methods.*.client_event_schema_uri", "resources.*.methods.*.server_event_schema_uri", "resources.*.methods.*.query_params_schema_uri", "resources.*.methods.*.event_name_separator", settings.require_websocket_dependencies]
open_in_later_phase:
  - criterion: `webSocketPathParameter`: the only generated example is a Castiron file
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
  - criterion: The WebSocket upgrade 401 replay under OAuth2: no source, no replay shipped
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
  - criterion: The four `streamingMethodShape` refusals: no source
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
---

# F14 — Streaming (SSE / JSONL) and WebSockets

**Area: runtime · Phase 1 · Stainless parity: full for SSE; JSONL and WebSockets partly UNCONFIRMED**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature turns a streaming endpoint into a typed iterator of events. Endpoints can stream
Server-Sent Events (SSE) or newline-delimited JSON (JSONL). The feature also turns a declared WebSocket
endpoint into a typed, reconnecting connection object. A **streaming handler** (one `streaming.on_event`
rule) decides what each SSE event means.

**Must do — streaming methods**
- A method becomes a streaming method when it has a `streaming` block.
  - `type` is `sse` or `jsonl`. It is inferred from the response media type and falls back to `sse`.
  - `param_discriminator` is required. It names the request parameter that switches streaming on (e.g.
    `stream`). `null` means the endpoint always streams.
- **Dual-mode endpoints** produce two request types:
  - `<params_type_name>NonStreaming` and `<params_type_name>Streaming`.
  - Without `params_type_name`, the name is inferred and `Streaming/CannotInferParamsName` (Note) is
    raised.
  - Union-typed params are `Streaming/UnsupportedParamsStructure` (Error).
- **Event type.**
  - `stream_event_model` (`<resource>.<model>`) types each event. Without it, the response schema is
    used.
  - `method_name` (a string, or a per-language map for `go` and `ruby`) names the separate streaming
    method in languages that need one.
  - `skip` disables streaming generation for the method.
  - `synthesize_event_and_data_properties` is a documented key whose effect is UNCONFIRMED. It is parsed
    and raises a "not yet honoured" Warning (P1).
- **Validate handlers at generation time.**
  - Two fallthrough handlers raise `Streaming/DuplicateFallthroughEvents` (Warning).
  - Overlapping handlers for one event type raise `Streaming/ConflictingEventTypeHandling` (Warning).
  - A handler list with no `yield` raises a Warning, because users would receive no data.

**Target contract — SSE and JSONL** (tested by [F20](f20-target-contract.md))
1. **SSE parsing** follows the WHATWG event-stream format:
   - `event`, `data`, `id` and `retry` fields;
   - multi-line `data` joined with `\n`;
   - comment lines ignored;
   - a blank line dispatches the event.

   *Note, 2026-12-05 (M7 task 636).* Unlike WHATWG, the TypeScript decoder (`_iterSSEMessages`) also
   dispatches an event with a non-empty `event:` line and no `data:` line, with empty data, as the
   reference SDK's does ([observed, AN-M7 8](../03-stainless-reference/typescript-output-observed-2.md)).
   `Stream` still gives such an event to no handler, so an `event: ping` keep-alive never reaches
   `JSON.parse`. A field value holding U+2028 is read whole.
2. **Handler evaluation.** `streaming.on_event` handlers are evaluated in declared order, and the
   **first match wins**.
   - `event_type` matches the event name. It may be a string or a list. `null` matches only events with
     no `event:` line.
   - `data_starts_with` matches a prefix of the data.
   - `kind: fallthrough` matches anything.
3. **Actions.**
   - `yield` parses the data as JSON into the event type. If `error_property` is set and that property is
     present and truthy, the SDK raises an API error carrying it instead.
   - `done` ends iteration, keeps reading the connection to its end, and ignores the rest.
   - `error` parses the event as an error and raises it. The error body is `error_property` if set,
     otherwise the whole data.
   - `break` ends iteration and closes the connection **without** draining.
   - `continue` skips the event.
4. **No handler matches.** The event is skipped. This tolerates new event types (forward-compatible).
   Stainless's behaviour is UNCONFIRMED.
5. **No `on_event` config.** Stainlex behaves as if one `{kind: fallthrough, handle: yield}` handler
   were configured. Stainless's default is UNCONFIRMED.
6. **JSONL.** Each non-empty line is one event, parsed as JSON and yielded. Whether `on_event` applies
   to JSONL is UNCONFIRMED. Stainlex applies only `data_starts_with` and fallthrough matching.
7. **Errors before the stream.** A non-2xx status raises the normal error hierarchy ([F16](f16-errors.md))
   before any event is yielded. Connection failures before the response headers arrive are retried
   ([F12](f12-retries-timeouts-idempotency.md)). Nothing is retried once the first event has been read.
8. **Closing early.** Breaking out of iteration, or calling close or abort, releases the connection.
   No background read continues.

**Target contract — WebSockets** (`type: websocket`; TypeScript and Python only. Other targets emit
`Unsupported/WebSocketMethod`, a Note)
1. **Declaration.**
   - `path` is the handshake path, with path parameters.
   - `client_event_schema_uri` and `server_event_schema_uri` must both be discriminated unions:
     - not a union: `WebSocket/EventSchemaIsNotAUnion` (Error)
     - a union with no discriminator: `WebSocket/EventSchemaIsNotADiscriminatedUnion` (Error)
     - an event without the discriminator property: `WebSocket/EventMissingDiscriminator` (Warning), and
       the event is skipped
     - an event whose discriminator is not an enum: `WebSocket/EventDiscriminatorNotAnEnum` (Warning),
       and the event is skipped
   - `query_params_schema_uri` types the handshake query.
   - A resource may have at most one WebSocket method. A second is `WebSocket/MultipleMethodsOnResource`
     (Error).
2. **Surface.** The connection offers `send(event)`, server events by discriminator (handler
   registration *or* async iteration, never both), and `close()`.
3. **Reconnection.**
   - Reconnection happens only when the user supplies a reconnecting handler. That handler may abort, or
     override the query and headers.
   - Reconnect options: maximum retries, initial delay, maximum delay. The Stainless docs state no
     defaults. Stainlex uses 5, 0.5 s and 8 s (MB-8), which one Stainless-generated TypeScript SDK
     shows (`WS-M2b 4`); they stay UNCONFIRMED for Stainless in general.
   - The handler may return new query parameters or abort. Overriding headers is not observed
     (`WS-M2b 4`).
   - Automatic reconnect on close codes 1001, 1005, 1006, 1011, 1012, 1013 and 1015.
   - Sends made while reconnecting are queued in memory, up to 1 MB by default, and flushed after
     reconnecting. A send that would overflow the queue is discarded and reported as an `error` event
     (`WS-M2b 6`); it does not throw.
4. **Browser classes** (TypeScript) are generated only for unauthenticated, query-parameter or
   `Sec-WebSocket-Protocol` auth.
5. **Dependencies.**
   - Node needs `ws`, declared as an optional peer dependency only by SDKs that have a websocket
     method ([D23](../06-decisions/decision-log-phase-1.md)). Python needs `websockets`, through an extra whose name `targets.python.options.websockets_extra_name`
     controls ([F22](f22-python.md)).
   - `settings.require_websocket_dependencies` is a documented boolean that lists the WebSocket
     dependencies as required rather than optional ([config reference](../03-stainless-reference/config-reference-readme-openapi-settings.md)).
     In TypeScript, stainlex reads that as writing `ws` as a non-optional peer dependency (MB-6).
   - Requiring the dependencies with no WebSocket endpoint raises
     `WebSocket/DependenciesRequiredButNoEndpoints` (Warning).

**Per-language surface**
- **TypeScript:** a single method overload, `create({ ..., stream: true })`, returns an async-iterable
  `Stream`. WebSocket clients are one class per resource with separate Node and browser entry points.
- **Python:** a separate `create_streaming(...)`-style method, sync and async. WebSocket `connect()`
  returns a context manager, with `event_name_separator` helper namespaces.
- **Go:** a separate streaming method returning an iterator, named by `method_name.go` when set.

**Stainless behaviour honoured**
- The streaming method keys and handler schema come from S3. Handler semantics, first-match order and
  the per-language overload-versus-separate-method split come from S5. The WebSocket keys, reconnection,
  close codes, queue and browser rules come from S7. Codes come from S9.
- **Discrepancy.** The streaming guide (S5) mentions only SSE, while the config reference (S3) defines
  `type: jsonl`.
- WebSockets were early access in Stainless.
- Reference: [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md).

**Out of scope**
- Stream accumulators and helpers such as OpenAI's `.finalMessage()`. These are customer code
  ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)).
- WebSocket targets beyond TypeScript and Python until Stainless parity evidence exists.

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S5: https://www.stainless.com/docs/sdks/configure/streaming/, retrieved 2026-10-28.
- S7: https://www.stainless.com/docs/sdks/configure/websockets/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- SSE format: https://html.spec.whatwg.org/multipage/server-sent-events.html, retrieved 2026-10-28.

**Acceptance** (conformance scenarios)
1. Handlers `[{data_starts_with: "[DONE]", handle: done}, {kind: fallthrough, handle: yield}]` over a
   stream of 3 JSON events followed by `[DONE]` yield exactly 3 typed events.
2. An `event: error` event matched by `{event_type: error, handle: error}` raises an API error carrying
   the event data.
3. `break` closes the socket immediately. `done` reads to EOF first.
4. A dual-mode `create` with `stream: false` returns the full response type, and with `stream: true`
   returns an iterator.
5. A WebSocket server closing with code 1006 triggers a reconnect only when a reconnect handler is
   given. A message sent during the reconnect is delivered after it.

**Status notes** (dated notes, rulings and fix rounds, moved 2026-11-10): [F14 status notes](f14-streaming-and-websockets-status.md).


---

**Depends on:** [F6](f06-resources-and-methods.md), [F7](f07-models-and-naming.md),
[F10](f10-client-and-environments.md), [F12](f12-retries-timeouts-idempotency.md), [F16](f16-errors.md)
**Applies:** [P1, P6, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M3 task 240, round 3, D86, ruling M74): status `built`.** Acceptance 1 to 5 pass in TypeScript as the scenarios `f14-acceptance-1` to `-5` (`streaming` row). Owned by phase 2 and not holding the page, with the notes in the [status page](f14-streaming-and-websockets-status.md):
- `streamingMethodShape` refusals: F14 (phase 2, OM-6);
- the WebSocket kinds `webSocketEventShape`, `webSocketTypeNameClash` and `webSocketPathParameter`: F14 (phase 2, OM-1);
- the WebSocket upgrade 401 replay under OAuth2: F14 (phase 2, OM-6);
- `stream_event_model` is built (the key resolves a model of the method's own resource). The parity row `messages-create-overloads`, `Stream<Message>` against `Stream<RawMessageStreamEvent>`, is a config input, not a stainlex gap: the derived parity config gives no `stream_event_model` and `RawMessageStreamEvent` has no spec component (task 223b; [parity report](../07-implementation/phase-1/m3-parity-report-v1.md)). Owner: the real Stainless config (phase 2, `stainlex adopt`).

**2026-11-10 (M4 task 308, D103): carry-over evidence verdicts.** Sources: recon R4 and R5 (pinned SHAs, retrieved 2026-11-10) and the [M4 design](../07-implementation/phase-2/m4-design-v1.md) §3.4 and §5. A file counts only under the provenance rule (design §3.4, D103 item 2: Stainless banner on a release before the generator switch; a bannerless runtime file only when identical across two independent same-vintage SDKs). "Phase 3" below means owner "phase 3, re-check on new evidence" (D103 item 4); the diagnostic or refusal stays. No status change.

- `webSocketPathParameter`: **re-owned on provenance.** The only generated example (R5 §3) is OA-TS `src/resources/live/**`, whose banner reads Castiron, not Stainless; the docs say only that the path supports path parameters. Owner: phase 3.
- WebSocket upgrade 401 replay under OAuth2: NO SOURCE (R5 §4); F11 already calls its HTTP 401 replay a stainlex decision. No upgrade replay is shipped. Owner: phase 3.
- The four `streamingMethodShape` refusals: NO SOURCE (R5 §5). Dual-mode by a boolean `stream` (AN `messages.ts:58-70,102`) and the stand-alone JSONL method (AN `batches.ts:148-168`) are evidenced and already covered. The refusals stay. Owner: phase 3.

**2026-11-14 (M5 task 407, fix round 1): an empty `event_type` list is refused.** The config schema now requires
an `event_type` list to name at least one type (`Config/SchemaViolation`). An empty list would match nothing, and
both the TypeScript and the Python renderers would write a condition with no terms. The Stainless docs state no
rule for it, so the refusal is stainlex's reading (UNCONFIRMED).

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 3 open entries in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.
