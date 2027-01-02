---
id: F21
title: TypeScript target
status: in-progress
area: target
phase: 1
depends_on: [F3, F10, F11, F12, F13, F14, F15, F16, F17, F18, F19, F20]
stainless_keys: [targets.typescript, targets.typescript.package_name, targets.typescript.options.browser, targets.typescript.options.browser.state, targets.typescript.options.browser.message, targets.typescript.options.browser.headers, targets.typescript.options.node_migration, targets.typescript.options.node_migration.previous_version, targets.typescript.options.node_migration.migrated_version, targets.typescript.options.enable_treeshaking, targets.typescript.options.package_manager, targets.node, targets.node.package_name, targets.node.options.browser.state, x-stainless-typescript-use-array-suffix]
open_in_later_phase:
  - criterion: Success metric M4, a third TypeScript SDK with 0 failures of its old tests
    owner: phase 4
    reason: hypeman-ts and isaacus-typescript pass; grid is refused, 45 of its 47 findings being shapes that this target does not write yet; no acceptance line of this page waits on it
---

# F21 — TypeScript target

**Area: target · Phase 1 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is the TypeScript target writer: it turns the SDK model into a TypeScript SDK that runs on
Node, Deno, Bun and edge runtimes with **zero runtime dependencies** and native `fetch`
([P4](../01-principles/principles.md)). It is the first target to ship, so it is also the reference
implementation of the [target contract](f20-target-contract.md).

**Must do**
- **Supported runtimes.** Emit code that runs on Node 20+ ([D96](../06-decisions/decision-log-phase-1-m2.md)), Deno 1.28+, Bun 1.0+, Cloudflare Workers,
  Vercel Edge and Nitro 2.6+, and compiles under TypeScript 4.9+ with `moduleResolution` `bundler` or
  `NodeNext`, as Stainless documented ([TS docs](https://www.stainless.com/docs/sdks/typescript/)).
  Stainless-generated SDKs in the wild state Node 20+ (lithic-node, anthropic-sdk-typescript) or 22+
  (openai-node), so the floor stainlex emits for a migrated SDK is the floor that SDK already
  advertises. Stainless documented 18+; stainlex's default for new SDKs is Node 20+ (D96), because the global
  `File` that uploads need arrives in Node 20.
- **Zero dependencies.** The SDK depends on nothing at runtime, with two conditional exceptions:
  - `standardwebhooks`, only when a `webhook_unwrap` method exists ([F17](f17-webhooks.md)), as
    Stainless output did ([lithic-node](https://github.com/lithic-com/lithic-node));
  - `ws` as an optional peer dependency, only when a `websocket` method exists ([D23](../06-decisions/decision-log-phase-1.md)).
- **Formatting.** Output is formatted with Prettier 3, run in-process at a pinned version, which is the
  formatter Stainless's own TypeScript SDKs use ([D24](../06-decisions/decision-log-phase-1.md)).
- **Package layout**, matching lithic-node at v0.143.0:
  - `src/client.ts` (the client class), `src/index.ts`, `src/resources/**` (one file or folder per
    resource), `src/core/*` (public runtime pieces: API promise, errors, pagination, uploads),
    `src/internal/*` (private helpers), `src/lib/` (custom code, never written by the generator).
  - `api.md`, `README.md` and repo scaffolding from [F34](f34-readme-and-repo-scaffolding.md); tests from
    [F35](f35-tests-and-mock-server.md).
  - Dual ESM (`.mjs`) and CommonJS (`.js`) output with an `exports` map, and a Deno tsconfig.
- **Idioms.**
  - `new Client({ apiKey, environment })`; each option falls back to its environment variable.
  - Every method takes its params object, then an optional per-call options object (`maxRetries`,
    `timeout`, `signal`, headers). `client.withOptions({...})` returns a configured copy.
  - Models are **types only** (interfaces and discriminated unions), never runtime classes. Property
    names keep their wire casing ([TS docs](https://www.stainless.com/docs/sdks/typescript/)).
  - Methods return an `APIPromise` that resolves to the parsed body and also exposes
    `.asResponse()` and `.withResponse()`.
- **Browser use.** `options.browser.state` controls browser support. `disallow` throws on construction in
  a browser. `dangerous_allow` requires the caller to pass `dangerouslyAllowBrowser: true`. `allow`
  permits it. `options.browser.message` customises the error text and `options.browser.headers` adds
  headers to browser requests.
- **Tree-shaking.** `options.enable_treeshaking: true` writes a base class per resource (`BaseCharacters`,
  with a `_key`), `BaseX` exports beside each class, `src/tree-shakable.ts` with `createClient({ resources })`,
  a README section and generated tests that also run against the base classes (M5c task 507; [status
  note](f21-typescript-status.md)). It is off unless set, and then the output is what it was before the option.
- **Package manager.** `options.package_manager` selects pnpm or yarn for the repo scripts. The default
  is yarn under `typescript.2025-10-08` and pnpm from `typescript.2025-10-10`
  ([F3](f03-editions.md)).
- **Migration from `node`.** `targets.node` is read as `targets.typescript` and raises
  `Migration/DeprecatedTarget` (Warning); setting both is Fatal. `options.node_migration.previous_version` and
  `migrated_version` generate `MIGRATION.md` describing the move.
- **Legacy naming.** The `x-stainless-typescript-use-array-suffix` extension, owned by
  [F8](f08-openapi-extensions.md), must be honoured exactly here, because SDKs that used it already
  export those names. M1b task 33 names an inline array item that carries it as its property's
  singular plus `Item` (Cloudflare's `Request.RequestItem`; erratum 33-R2). On a declared model it
  is `Config/NotYetHonoured`, because no source shows what it does to a name the config gives.
- **MCP server.** `options.mcp_server` adds `packages/mcp-server`; it is specified by
  [F31](f31-mcp-server.md).

**Runtime features in TypeScript**

| Feature | How it surfaces |
|---|---|
| [F10](f10-client-and-environments.md) Client and environments | Constructor options object; `environment: 'sandbox'`; `baseURL` and `<PREFIX>_BASE_URL` |
| [F11](f11-authentication.md) Authentication | `apiKey`-style options read from `<PREFIX>_API_KEY` and friends; OAuth client credentials cached in the client |
| [F12](f12-retries-timeouts-idempotency.md) Retries, timeouts, idempotency | `maxRetries`, `timeout` (ms) on client and call; idempotency header generated automatically when configured; per-call `idempotencyKey` (confirmed in lithic-node `RequestOptions`, [D24](../06-decisions/decision-log-phase-1.md)) |
| [F13](f13-pagination.md) Pagination | `for await (const item of client.x.list())`; `page.hasNextPage()`, `page.getNextPage()` |
| [F14](f14-streaming-and-websockets.md) Streaming and WebSockets | `stream: true` overload returns an async-iterable `Stream`; `break` or `AbortSignal` cancels |
| [F15](f15-file-uploads.md) Uploads | `toFile()`, `File`, `fetch` `Response`, `fs.ReadStream` |
| [F16](f16-errors.md) Errors | `APIError` with `BadRequestError` … `InternalServerError`, `ConflictError` for 409, `APIConnectionError`, `APIConnectionTimeoutError` |
| [F17](f17-webhooks.md) Webhooks | `client.webhooks.unwrap(body, headers)` and a verify-only method; names follow config |
| [F18](f18-escape-hatches.md) Escape hatches | `.asResponse()`, `.withResponse()`, `client.get/post(path, opts)`, `fetch` and `fetchOptions`, `logLevel` and `<PREFIX>_LOG` |
| [F19](f19-serialisation-and-presence.md) Serialisation | `undefined` omits, `null` sends null; unknown response fields kept on the object |

**Stainless behaviour honoured**
- `targets.typescript.package_name` (required) is the npm name, which is public surface
  ([config reference](https://www.stainless.com/docs/reference/config/)).
- `options.browser.{state, message, headers}`, `options.node_migration.{previous_version,
  migrated_version}`, `options.enable_treeshaking` and `options.package_manager` behave as above
  ([TS docs](https://www.stainless.com/docs/sdks/typescript/)).
- **Conflict, UNCONFIRMED:** the config reference allows only `pnpm` and `yarn` for `package_manager`,
  while the TypeScript page also mentions `npm`. Stainlex accepts all three and raises a Note for `npm`.
- **Conflict, UNCONFIRMED:** the TypeScript page calls `disallow` the default browser state for most
  SDKs, while anthropic-sdk-typescript behaves as `dangerous_allow`. Stainlex defaults to `disallow`;
  a migrated config states its value explicitly.
- Publishing to npm and JSR (`publish.npm`, `publish.jsr` and their sub-keys) is owned by
  [F39](f39-publishing.md).
- References: [TypeScript target](../03-stainless-reference/targets/typescript.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).
- `targets.node.package_name` and `targets.node.options.browser.state` are read as their
  `targets.typescript` equivalents ([machine schema](https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json)).

**Known divergences** — none recorded for TypeScript. It is the baseline the
[F20 divergence table](f20-target-contract.md) compares the other targets against.

**Out of scope**
- React Native support beyond what polyfills allow, which Stainless also left to the user.
- A runtime validation layer (Zod or similar). Stainless SDKs did not validate responses at runtime.

**Evidence**
- https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (Stainless's machine config schema, Wayback capture of 2026-05-17), retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/typescript/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/editions/, retrieved 2026-10-28.
- https://github.com/lithic-com/lithic-node (tag v0.143.0), retrieved 2026-10-28.
- https://github.com/anthropics/anthropic-sdk-typescript, retrieved 2026-10-28.
- Notes: [raw 06 §2](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 02 §2](../99-method/raw/02-sdk-runtime-and-targets.md).

**Acceptance**
1. The generated SDK passes the [F20](f20-target-contract.md) conformance suite on Node 20, Node 22,
   Deno and Bun.
2. `npm ls --prod` on the built package lists no dependencies when no webhook method is configured.
3. **Public-surface parity, structural checklist** against lithic-node v0.143.0 and
   anthropic-sdk-typescript: the same `src/` layout; a default-exported client class taking one
   options object with `apiKey` read from `<PREFIX>_API_KEY`; the same error class names; `for await`
   auto-paging plus `hasNextPage()`/`getNextPage()`; `.asResponse()`/`.withResponse()`; a per-call
   options second argument.
4. The output-parity check ([output parity](../04-migration/output-parity.md)) passes against the last
   Stainless build of a migrated TypeScript SDK.
5. A config with `targets.node` alone builds the same output as the equivalent `targets.typescript` and
   raises `Migration/DeprecatedTarget`.
6. With `options.browser.state: disallow`, constructing the client in a browser-like environment throws
   the configured `message`.

**Status notes** (dated notes, rulings and fix rounds, moved 2026-11-10): [F21 status notes](f21-typescript-status.md).

---

**Depends on:** [F3](f03-editions.md), [F10](f10-client-and-environments.md),
[F11](f11-authentication.md), [F12](f12-retries-timeouts-idempotency.md), [F13](f13-pagination.md),
[F14](f14-streaming-and-websockets.md), [F15](f15-file-uploads.md), [F16](f16-errors.md),
[F17](f17-webhooks.md), [F18](f18-escape-hatches.md), [F19](f19-serialisation-and-presence.md),
[F20](f20-target-contract.md)
**Applies:** [P1, P2, P4, P7, P9](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M4 task 308, D103): carry-over evidence verdicts.** Sources: recon R4 and R5 (pinned SHAs, retrieved 2026-11-10) and the [M4 design](../07-implementation/phase-2/m4-design-v1.md) §3.4 and §5. A file counts only under the provenance rule (design §3.4, D103 item 2: Stainless banner on a release before the generator switch; a bannerless runtime file only when identical across two independent same-vintage SDKs). "Phase 3" below means owner "phase 3, re-check on new evidence" (D103 item 4); the diagnostic or refusal stays. No status change.

- `runtime-typed-forms` (20), `page-runtime-departures` (6), `runtime-own-members` (5) and `per-endpoint-base-url` (3): EVIDENCE FOUND (R4 §6). The runtime files carry the Stainless banner in AN (43686025, 2026-04-07), LI (a443d3c3, 2026-06-23) and OA v7.0.0 (cf810ed5, 2026-07-27), all before Castiron (banners checked 2026-11-10). Citations: `core/error.ts:11,61-63`, `core/api-promise.ts:33,87,93`, `core/pagination.ts:148,230,295`, `client.ts:784-790`, `internal/request-options.ts:77`, `client.ts:522-524`, bot commit 9be46a80. Of the five own-member rows, `[Symbol.species]` is absent from every SDK and `__security` belongs to per-endpoint security (OA only). The per-endpoint trigger (config `servers`) is unobserved. Owner: M5c build rows.
- `nullable-model-alias` (3): PARTIAL, one instance (R4 §6; AN `beta/messages/messages.ts:1163,1572,3027`). Owner: phase 3. **2026-12-06 (M7 parity round 5): EVIDENCE FOUND for property uses, fixed there.** Four pins agree: a component that is itself nullable is declared without `null` and each object property that `$ref`s it takes it (AN; hypeman-ts `resources.ts:88,299@22f83f9d`; anthropic-sdk-python `beta_iterations_usage.py:16`, `beta_usage.py:30@40155dac`; hypeman-go `resource.go:358@8dd4897f`). The shared model now writes it ([typescript output observed 2](../03-stainless-reference/typescript-output-observed-2.md) AN-M7 9); the rule and its 3 rows leave the M3 list. Only a component used solely as properties takes the rule. One with any other use (response, request body, union variant, array item) keeps the pre-round-5 form, its declaration nullable, because no pin shows a mixed use (fix round 2; UNCONFIRMED, owner phase 3).
- `resource-namespace-omits-model` (2): PARTIAL, observed with no rule (R4 §6; AN `messages/messages.ts:2640`). Owner: phase 3.
- `error-type-field` (21) and `InputSchema#required` (1): hand-written (R4 §6; AN `core/error.ts:22-37` from human commit 4bf637d9, `beta/messages/messages.ts:2350` from human commit 2768590e). Moved to [F37](f37-custom-code-preservation.md); dropped from F21.
- NDJSON request bodies (the `open_in_later_phase` entry): owner M5c (TS); see [F15](f15-file-uploads.md). *Done 2026-11-11 (M5c task 497): the TypeScript target writes `application/x-ndjson` request bodies (F15 note of that date); the entry is removed (2026-12-08). JSON Lines bodies and an optional NDJSON body stay refused, F15's.*

**2026-11-10 (M5c task 490, evidence triage).** Rule: [provenance appendix](../07-implementation/phase-2-plan-v1.md) (banner before any generator switch; a line in a generated file from a bot codegen commit; identical across independent SDKs). "Phase 3" means owner "phase 3, re-check on new evidence". Pins and citations: [M5 TypeScript pool](../07-implementation/phase-2/m5-typescript-pool-v1.md). 
- `enable_treeshaking`: **ADMITTED, M5c task 507.** `src/tree-shakable.ts` is the same 102 lines in five independent bannered SDKs (cloudflare, together, beeper, hubspot, believe); the believe commit `e335bef3` (bot) is a clean before/after of the whole option (Base resource classes with `_key`, `BaseX` index exports, `tsc-multi.json` `pureClassAssignment`, README section, doubled generated tests).
- The F21 refusal kinds listed in the 2026-11-08 task 116 note and the OD-71 gaps (a 3.1 sibling `description` beside a `$ref`; only the first `$ref` hop checked): **phase 3.** Each needs a spec paired with its generated output; none was paired (live spec URLs return 404), and no bannered SDK read shows the shape.

**2026-12-05 (M7 task 636, parity round 1).** A request body the spec marks `required: true` keeps the params argument that carries it required (`body: XParams`, no `| null | undefined = {}`), even when no field of it is required; the generated "only required params" test passes `{}`. Pins: hypeman-ts `22f83f9d` `src/resources/instances/instances.ts:52,177` (and its `tests/api-resources/instances/instances.test.ts:245`), grid-js-sdk `f876a478` `src/resources/config.ts:46`; AN 0.85.0's spec has no such operation. A method with a positional body field keeps the optional form, since no pin shows one (UNCONFIRMED).

**2026-12-05 (M7 task 639, parity round 4).** A positional path argument, and any local named for a parameter, is
the wire name camelCased after splitting a camelCase wire name at its humps, so its initialisms are upper-cased as a
snake_case name's are: `{snapshotId}` is `snapshotID` (hypeman-ts `22f83f9d` `src/resources/snapshots.ts:35`,
`src/resources/instances/volumes.ts:22`). The split is the TypeScript writer's (`TypeScriptNamingService.toParameterName`),
as the Go writer's is; the shared namer is unchanged. The runtime's client hooks name their parameters as AN 0.85.0
does (observed H-M7 1).

**2026-12-05 (M7 task 639, parity round 4b, controller rulings).** Evidence in [observed, H-M7 7 to 17](../03-stainless-reference/typescript-output-observed-2.md).
- **TypeScript-only, pinned (H, I, G):** one environment writes no `environment` option and no `environments` map,
  and `#baseURLOverridden` compares with its URL; one security scheme returns its header from `authHeaders` with no
  per-scheme helper; an SDK with no pagination writes no `getAPIList`/`requestAPIList`, ships no
  `core/pagination.ts` or `src/pagination.ts`, and leaves the page type out of `WithRequestID` (this narrows N1,
  which read AN, an SDK that pages). `buildRequest` copies its options as the pins do, and hands the caller's own to
  `buildHeaders`, so the idempotency key still survives retries.
- **Shared model (F7):** a model named like its own resource's class keeps its name (H and hypeman-go both keep
  `Resources`); TypeScript merges the class and the interface, re-exports the name once and assigns no class to
  the client for it. The sub-resource clash (`SnapshotSchedule`) is still renamed: TypeScript would have to reach the
  model through the parent's module namespace, which its type writers cannot name per file yet.
- **Pin conflicts (ruling 3):** none follows the config `edition` (H-M7 15), so stainlex follows the newest pin that
  carries the file. Without `enable_treeshaking` no `Base<Client>` is written: the client base template is the client
  class (narrows D62's output; OA `cf810ed5`). `protected _options` and `requestID` stay (OA, AN; UNCONFIRMED, as OA's lines were not checked line by line), and so do the
  `…Param` pairs (CF). AN's split is a measured version difference in the re-pinned M3 list; hypeman's older forms
  are recorded with its verdict.

**Status note, 2026-12-08 (M7 close, [D115](../06-decisions/decision-log-phase-2-close.md)).** By the user's decision of 2026-12-06 (triage B-2), task 499's local run is the matrix run for acceptance 1's Node 20 and Deno part ([F21 status](f21-typescript-status.md)). Node 20's 118 of 120 is the floor: its two failing rows are the browser WebSocket scenarios, and Node 20 has no global `WebSocket`. Deno's one failing row, `f14-websocket-browser-reconnect`, is owned by phase 3. Bun is not covered by the ruling: its only record is CI run 4 (120 of 120, Bun 1.4.4). The NDJSON entry is removed, done by M5c task 497. The page stays `in-progress`, with every open entry owned by phase 3.

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4, so every open entry that named `phase 3` now names `phase 4`, except the Deno row `f14-websocket-browser-reconnect`, which stays `phase 3` (D115: F31's code tool needs a pinned, seeded Deno). No criterion changed.

**Note, 2026-12-25 (D129, D168).** The Deno reconnect row `f14-websocket-browser-reconnect` (D115) stays owned by `phase 3`: F31's code tool needs a pinned, seeded Deno, and phase 3 now holds F31. It is the only phase 2 carry-over item that does not move to phase 4.

**Note, 2026-12-25 (D129, D168).** Wire equality for acceptance 3 and 4 (D108) and Bun's owner (proposed at the phase 2 close, no ruling) are owned by `phase 4`. Bun has no recorded run on the Node 20 floor; the owner is still a proposal, not a ruling.

**Note, 2027-01-01 (the two naming differences of M4 task 308).** Read from the wiki's records only.
- **`nullable-model-alias` (3): a rule explains all three, and it is built** since 2026-12-06 (AN-M7 9): a nullable component
  used only as properties is declared without `null`, and each property that refers to it takes the `null`. The three recorded
  lines are one declaration and its two uses (AN `beta/messages/messages.ts:1163,1572,3027`), and three more pins agree. Tests:
  `model-definition.service.spec.ts` (`task ants5`, `fix round 2`) and `test-values.acceptance.spec.ts`. The open entry was
  left over, so it is removed. A nullable component with a mixed use stays UNCONFIRMED; no recorded case has one.
- **`resource-namespace-omits-model` (2): no rule holds.** The record is two names, `WebSearchToolResultErrorCode` and
  `BetaIterationsUsage`, in one SDK whose real config is not public. It doesn't say what the two share that the models
  kept in the namespace lack. **The one observation that decides:** an SDK built from a config we have, whose resource file exports a
  declared model that its namespace leaves out. That model's entry in the config, beside a kept one's, shows the trigger.
  Until then stainlex lists every model the file exports: a name more than the reference, never one fewer. Accepted as a
  difference, and closed, by [D272](../06-decisions/decision-log-phase-3-v2.md).

**Note, 2027-01-01 (acceptance 1, the Deno row): the cause is Deno's, and the SDK now copes with it.** The full Deno row passes (142 passed, 0 failed, 16 excepted), so the open entry is removed. The proof is in the [status notes](f21-typescript-status.md).

**Note, 2027-01-01 (F46 T3): a method with no response content sends `Accept: */*`.** It sent the runtime's default,
`application/json`. hypeman-ts sends `*/*` on all eight of its `DELETE`s that return nothing
([H-M7 19](../03-stainless-reference/typescript-output-observed-2.md)), and our Go and Python SDKs did already; the CLI sends
through the Go SDK and the MCP server through this one. The rule is `resolveAcceptMediaType`, for every verb (UNCONFIRMED on
any but `DELETE`). An `Accept` given with the call still wins; one in the client's default headers does not, as with every
`Accept` a method writes (T12) and as in Python. Spec: `request-placement.acceptance.spec.ts`, "a response with no
content is asked for with Accept: */*".

**Acceptance 4, where it stands (2027-01-01).** Not met. On hypeman-ts, the one tier A TypeScript SDK with a measured verdict,
check 1 passes with 0 and check 2 has 61 rows. Of the 81 requests its switched-on mock tests send, 8 differed, all by the
`Accept` above; the next parity run has to show 0. isaacus builds now and is not measured yet; grid is refused (D107).

**Note, 2027-01-01 (F46, second measurement at `c97e1ec96`): two kinds of hypeman's rows broke a caller's code, and are mended.**
- **A model named like a sub-resource class of its resource keeps its name** (H-M7 7: `SnapshotSchedule` beside
  `instances.snapshot_schedule`; it was `SnapshotSchedule2`). This replaces "is still renamed" in the round 4b note above. The
  parent's namespace and index export the type; the class is neither assigned nor exported there (that the directory's own `index.ts`
  leaves the class out is a choice, UNCONFIRMED), and every file names the model through the parent's module, as
  `InstancesAPI.SnapshotSchedule` (`mapModelNamespaces`, the rule `Shared.<name>` already had). The SDK model decides it
  (`isNameKeptBesideClass`), so Python and the other targets keep the name too; Python's class is `<Name>Resource` and never clashes.
  The model is still renamed when another resource has the class name of its resource, as their modules would share one name. Specs:
  `resource-class-clash.spec.ts`, `subresource-class-clash.acceptance.spec.ts`, `streaming.acceptance.spec.ts` ("imports its own module once").
- **A raw body takes what the pin's does** ([F15](f15-file-uploads.md), H-M7 4).

Acceptance 4 stays open: 61 rows were measured, then 50 after these mends (none of them was seen to break ordinary calls). The requests are
equal: 81 sent by the switched-on tests, 0 differ. isaacus-ts was measured for the first time: check 2 has 23 rows, all of them
of the newer runtime; its 2 rows of check 1 were the harness's ([F46](f46-stainless-migration.md)).

**Status note, 2027-01-02: every acceptance line has its proof at `e38c25ead`**
([run 53286743684](https://github.com/stainlexhq/stainlex/actions/runs/53286743684)).
1. **Met.** `f21-acceptance-1`, job "Runtime matrix", 158 scenarios on each: Node 24, Node 22, Bun 1.5.0 and Deno 2.9.8 pass all. Node 20 passes 156; its two
   are the browser WebSocket scenarios, the floor that D115 accepts.
2. **Met.** `f21-acceptance-2` in `m2-typescript-target.e2e.spec.ts`, job "E2E typescript-target" (24 passed).
3. **Met.** `surface.check-2-diff` in `test/parity/parity.spec.ts`, which needs the structural checklist, job "Parity".
4. **Met, judged by check 1** ([D276](../06-decisions/decision-log-phase-2-close.md)). The old tests of hypeman-ts and isaacus-typescript have 0 failures
   (`m7-parity.spec.ts`). Published and not deciding: 50 and 23 rows of the surface, whose four rare ways to break code are accepted and in the migration
   guide (D279), and no difference in the 81 requests that hypeman's switched-on tests send. This replaces "Acceptance 4 stays open" above.
5. **Met.** `f21-acceptance-5`, in the same job as line 2.
6. **Met.** `f21-acceptance-6` in `browser-guard.acceptance.spec.ts`, and the scenario `client/f21-acceptance-6` in the runtime matrix.

**What is open is the metric, not this page:** M4 asks for three TypeScript SDKs and has two ([success metric](../00-orientation/success-metric.md)).
