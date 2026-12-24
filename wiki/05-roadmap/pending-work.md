---
title: Pending work by phase
status: living list, updated 2026-11-10
---

# Pending work by phase

**Stainlex** is the open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. This page lists every piece of work that is known but not yet done, ordered by
the phase that owns it. Phases come from the [build order](build-order.md), and phase 1's milestones come
from the [phase 1 plan](../07-implementation/phase-1-plan-v1.md).

Where an item came from a review ruling, the ruling id is given. Rulings live in the execution ledgers under
`.superpowers/sdd/m1a-*-plan-v1/progress.md`:
- M1–M77 come from the model plan.
- F, T and S rulings come from the config and spec plans.
- M0's rulings are in [M0 rulings](../07-implementation/phase-1/m0-rulings-v1.md).

Tick an item off by deleting it once it lands, and note in its commit where it went.

---

## 0. At the M1b stop (now)

**Dated note, 2026-11-05.** The user settled the [M1b names page](../07-implementation/phase-1/m1b-names-to-confirm-v1.md)
([D56, D57](../06-decisions/decision-log-phase-1.md)), so its items are dropped from the list below: the
names and the UNCONFIRMED register (rows 1, 2, 7 and 9 stay labelled), the F7 acceptance 2 rewrite,
T38-a, the lone-`allOf` form of [Q33](../06-decisions/open-questions.md), the kind splits, the memo
convention, the digest-only refusal and I1's fix shape. Still open from that page: the memory-heavy runs
and the `.superpowers/sdd/` question, below.

**Dated note, 2026-11-06.** The user closed the M1a items above ([D59](../06-decisions/decision-log-phase-1.md)):
the `ISdkModel` review, the M1a names and the M1a rulings. The benchmark test-value fix landed in M1b
([D58](../06-decisions/decision-log-phase-1.md)); its final acceptance run is postponed by the user (run 2 was
stopped by the memory watchdog while other applications held the memory). `m1b-pipeline` is pushed up to
`f237376`; later commits are local. Still open from §0: the benchmark acceptance run, pushing, and deleting
`.superpowers/sdd/`.

**Dated note, 2026-11-06 (later).** M1b is closed and merged:
- the benchmark acceptance run passed at `8a64ded` ([benchmark](../07-implementation/phase-1/m1b-benchmark-v1.md));
- PRs #1 (M1a) and #2 (M1b) are merged into `main` at `e73270d`.

**Dated note, 2026-11-06 (M2a step 0).** Three rows are removed as closed: the benchmark's final numbers (done at
`8a64ded`), "decide whether to push or merge `m1-pipeline`" (stale, merged in PRs #1 and #2), and "watch the line
caps", superseded by the M2a line-cap splits (foundation tasks 2-4) and the measured table in the
[M2a foundation plan](../07-implementation/phase-1/m2a-foundation-plan-v1.md). "Enum output beyond M0's primitive" is
stale after M1b and is struck from the F10-F19 row in §2.

M2 is planned in the approved [M2 design](../07-implementation/phase-1/m2-design-v1.md)
([D60–D78](../06-decisions/decision-log-phase-1-m2.md)), as three milestones, M2a, M2b and M2c. **M2a starts
now on `m2a-runtime`, branched off `main`.** The §2 items move into the design's milestones. They are
ticked off here as they land.

### Waiting on the user
- [x] Review the [`ISdkModel` review](../07-implementation/phase-1/sdk-model-review-v1.md) and its open
  questions.
- [x] Confirm or rename everything on [M1a names to confirm](../07-implementation/phase-1/m1a-names-to-confirm-v1.md).
- [x] Accept or overturn the M1a rulings. The ones that cost most if wrong:
  - M43: models under sub-resources are refused.
  - M39: a method under `$shared` is an Error.
  - M46/M74: the status rule.
  - M59/M63: the scope of the relative-path rewrite.
  - M66: `workspace status` prints its findings.
  - M75/M76: the shipped fallbacks.
- [ ] The M1b names page is now confirmed (2026-11-05): decide whether to delete `.superpowers/sdd/`.

### Engineering
- [ ] The Linux leg, carried from M0 and still open:
  - `pnpm check` and the e2e suite on Linux;
  - the POSIX process-group kill;
  - the real `NodeFileWatcher` on Linux and macOS;
  - the no-hard-link fallback of `workspace init` on a real FAT/exFAT volume.
- [x] D51 hardening **(done: M5c task 506)**: a committed junction or symlink inside the repository that points at a UNC share is
  still realpath'd, so it reaches the network. Follow links one hop at a time with a lexical check per hop
  (M1a fix wave, residual concern 1). Not reachable by a spec edit alone.
- [ ] `child-process.service.spec.ts` failed once under full-suite load during M1b Task 30 and passed alone and on rerun. Capture the cause if it recurs.
- [x] Regenerate `wiki/_exports/`. It had not been regenerated since before M1a. **Done 2026-11-08 (M2c task 139):**
  regenerated with `python tools/generate-exports.py` in the task 139 commit, after the M2c regenerations at `d38bf9b2`,
  `260bab75`, `f5d554d5` and `79ff1c5e`. Never hand-edited.

---

## 1. Phase 1 · M1b — real APIs build

M1b's items landed in tasks 25–48 on `m1-pipeline` (2026-11-02 to 2026-11-04); the M1b close commit
records where each one went. Its whole-branch final review ran on 2026-11-04 and its fix wave
followed (§0 lists what waits on the user). What M1b left for
later is in §2 and on each feature page's **M1b status** note.

---

## 2. Phase 1 · M2 — runtime contract and the TypeScript target

**Dated note, 2026-11-08 (M2c close, task 139).** The rows CP6 names are ticked below with their commits. M2 is built
(D60, D64; proof in the [parity gate plan](../07-implementation/phase-1/parity-gate-plan-v1.md) §15). The 30 refusal
kinds that named an `(M2)` owner are re-owned: 14 by task 116 and 16 by OD-62 (task 139a). No `(M2)` owner text remains
in `packages/*/src` outside a spec that asserts it (TS-4, OD-60, OD-62, OD-72; `74d65d63`, `08e048be`). Each row still
open names its owner outside M2 here:

| Open row (above) | Owner | Source |
|---|---|---|
| F19 list or object path parameter (`pathParameterType`); `contentSerialisedParameter`; `headerParameterType` | F19 (phase 2); task 490: owner phase 3, re-check on new evidence (M5c task 490, 2026-11-10; [pool](../07-implementation/phase-2/m5-typescript-pool-v1.md)) | OD-62 |
| F8/F15 `x-stainless-param: false`, `excludedMediaType`, `fileInDeclaredModel` | F15 (phase 2); F8 (phase 2) for the `x-stainless-param` text | M2b task 86; TS-4; OD-62 |
| `paginatedMultipartBody` | F15 (phase 2) | OD-62; re-owned by D86 (2026-11-10) |
| F11 `missingCredentialOption`, `misplacedAuthKey`, `authBoundTransport`, `duplicateAuthHeader`; F10 option kinds | F11, F10 (phase 2); task 490: `duplicateAuthHeader` was lifted under per-endpoint security in M5c task 508 (done 2026-11-13; still refused with per-endpoint security off, for an alternative needing two same-header schemes together, and for a shared query parameter), the F11 cookie API key in 509, `missingCredentialOption` and the F10 option kinds are owner phase 3, re-check on new evidence (M5c task 490, 2026-11-10; [pool](../07-implementation/phase-2/m5-typescript-pool-v1.md)) | OD-62 |
| F21 kinds (`httpMethod`, `unsafeLocalName`, `intersection`, `aliasCycle`, `hiddenModel`, `excludedModelUsed`, `filePathCollision`, `clientMemberCollision`, `nestingDepth`, `duplicateParamsField`, `indexSignatureConflict`, non-omittable `emptyUnion`) | F21 (phase 2); task 490: owner phase 3, re-check on new evidence (M5c, 2026-11-10; [pool](../07-implementation/phase-2/m5-typescript-pool-v1.md)) | TS-4; OD-60; OD-72 |
| F7 `namingOverride`; `paramVariantTypeNameClash` | F7 (phase 2); task 490: owner phase 3, re-check on new evidence (M5c task 490, 2026-11-10; [pool](../07-implementation/phase-2/m5-typescript-pool-v1.md)) | TS-10; OD-58.2 |
| F35 `testValue`, `unsatisfiableComposition` | F35 (phase 2) | OD-62; task 124 |
| F14 WebSocket kinds (`webSocketEventShape`, `webSocketTypeNameClash`, `webSocketPathParameter`) | F14 (phase 2) | OD-62; re-owned by D86 and OM-1 (task 232, 2026-11-10) |
| F14 `streamingMethodShape` refusals (a dual-mode JSON Lines stream, a dual-mode method with a non-JSON or unwrapped non-streaming response, a non-boolean `param_discriminator`, a paginated stream) | F14 (phase 2) | task 240 (2026-11-10): no M3 task builds it and no source shows the shape; owner text in `unwritable-shape-owners.constant.ts` updated; OM-6 |
| F14 WebSocket upgrade rejected with 401 under OAuth2 does not invalidate or replay the token (was `M3, F14 and F11`, pending-work-m2b-close.md) | F14 (phase 2) | OM-7 (task 240, 2026-11-10): no M3 task owns it and no source shows Stainless's WebSocket auth replay |
| F13 spec-schema pagination keys | F13 (phase 2) | OD-7; re-owned by D86 (task 234) |
| F10-F19 and F20 close: F20 acceptance 3 and 4 evidence check; runtime matrix gaps (Bun, Deno, Node 18, now Node 20 by D96; Node 20 and Deno recorded in M5c task 499, Bun and Node 18 still open); the Bun `f15-acceptance-5` stall | M3 (F20, F21) | OD-74; D72; F20 and F21 status notes |
| F19 `+json request body media type; F11 non-Latin-1 basic credential and `disable_base64`; F11 row 21; F6 response-kind heuristic; F6/F7 row 25; F13 T43-a and `continue_on_empty_items`; F7 `param_model` helpers and `force_params_generation`; F7 row 16 | Each feature's own phase 2 (F19, F11, F6, F13, F7); task 490: F19 `+json`, F6/F7 row 25 and F13 T43-a are owner phase 3, re-check on new evidence (M5c task 490, 2026-11-10; [pool](../07-implementation/phase-2/m5-typescript-pool-v1.md)) | OD-76 (replaces "unassigned", 2026-11-08) |
| `lint --watch --format jsonl` | F42 (phase 2) | OD-76 |
| `Unsupported/ConstantNotEmitted` | F8 (phase 2) | OD-76 |
| The composition-root duplicates | M3, close-the-phase cleanup | OD-76 |
| The OD-71 known gaps | F21 (phase 2); task 490: owner phase 3, re-check on new evidence (M5c task 490, 2026-11-10; [pool](../07-implementation/phase-2/m5-typescript-pool-v1.md)); `enable_treeshaking` was built in M5c task 507 (done 2026-11-12) | OD-76 |
| F15 `nonJsonRequestBody`: NDJSON and JSONL request bodies (5 Cloudflare methods at the M2c benchmark re-run; added 2026-11-08) | F15 (phase 2) | M2-Q22; M1b benchmark page; re-owned to phase 2 by D86 (2026-11-10) |
| **Done 2026-11-12 (M5c task 494).** F7 a declared model named like a sub-resource class (a model `Cards` beside `accounts.cards`): the build failed at `tsc` with no diagnostic, because resource class names are not in `claimedTypeNames`. Not new, but M3 task 223a's sub-resource re-exports (`Accounts.Cards = CardsAPI.Cards;`, `export import Cards = …` in the parent namespace) add break sites. A fixture is in the task 223a review, item I-3 (added 2026-11-10) | F7 (phase 2) | D38; M3 task 223a review I-3 |

- [x] F19 (moved from M1b): `readOnly`/`writeOnly` are left out of inline request and response types
  (ruling F-d), but not inside a declared model used in a request, nor consistently inside a
  normalizer-V2 shared type used on both sides of the wire (M1a fix wave, I4); and sent defaults
  (`x-stainless-useDefault`) on declared-model and composed types are not checked against the model,
  so an enum model's default is sent unchecked. **Done 2026-11-07 (M2a task 51, M2-Q40; F19 dated note).**
- [ ] F19 (M2, ruling P10-a): a path parameter that is a list, an object, a list or object model, or a
  union with such a variant, refused as `pathParameterType`.
- [ ] F19 (M2, D5 concern 3, 2026-11-06): a `+json` request body such as `application/scim+json` is sent
  with `Content-Type: application/json`, not its own media type (Prism accepts it).
- [x] F21: no resource type reaches the root `src/index.ts` (ruling T31-c, Task 31); the reference
  SDK's root exports are F21's public surface. **Done 2026-11-07 (M2c task 118, `f044608a`, `d2efdc42`):** every top-level
  resource is a static of the client and every type `src/resources/index.ts` exports is in the
  client's namespace (`Acme.Account`), and the six root re-export modules AN publishes are written
  (AN-M2c 11 and 13). Executable parity coverage of the root and namespace exports is assigned to
  `surface.check-2-diff` (M3, ruling OD-56); no parity case covers them yet.
- [ ] F11 (task 42): a non-Latin-1 basic credential under `disable_base64` has no generate-time
  diagnostic (the UNCONFIRMED label stays on F11, not in the shipped runtime comment); and
  `disable_base64` on a bearer or API-key scheme is refused without a cited source (labelled
  UNCONFIRMED in code and on F11 since the M1b final fix wave).
- [x] F13: the `<pkg>/pagination` consumer test resolves the package through tsconfig `paths`, because
  the writer emits no `package.json` for that fixture (Task 43).
  **Done 2026-11-08 (M2c task 105, `22715240`, `7b4e89d7`, `85029b48`):** the writer emits `package.json` with an exports map built from the written paths.
- [x] F21 (moved from M1b): the SDK model carries no parameter descriptions, so a params field's doc
  comment is its `Path param:`, `Query param:` or `Body param:` prefix alone, where the reference SDK
  writes the description after it; and a rename rule for params fields whose local name is reserved
  or taken (refused as `unsafeLocalName`).
  **Dated note, 2026-11-08 (M2c tasks 114 and 116), ticked in part:** parameter descriptions are carried (task 114, `171209d7`, `25222189`, `566231a4`; OD-67, OD-71). The rename rule is not built: `unsafeLocalName` stays refused and is re-owned to `F21 (phase 2)` (task 116, `74d65d63`; TS-4). Owner of the rename rule: F21 (phase 2).
- [x] F11 (moved from M1b; task 42 built bearer, basic and header API-key auth): OAuth2 client
  credentials, refused as `oauth2ClientCredentials`; F11 acceptance 1–5. Per-endpoint security and an
  API key in the query are written since M2a protocol tasks 42 and 43, and `multipleSecuritySchemes` is
  gone. **Done 2026-11-07 (M2a protocol tasks 44–46):** the refusal is retired, and the `f11-*`
  conformance scenarios pass (F11 dated note).
- [ ] F11 (phase 2): an API key `in: header` whose name is not an HTTP token is not refused. The cookie key is **done 2026-11-13 (M5c task 509)**, F11 dated note.
- [ ] F11 (M2, ruling P12-b): a config that binds no option to a scheme some configured operation requires
  (its own `security`, else the root list, unless `{}` is an alternative) is refused as
  `missingCredentialOption`, because the client would send no credential. A bound digest option does not
  count (decision M10, 2026-11-05). Stainless may build it as a credential-less SDK
  (UNCONFIRMED, D38). Reading the `security` lists in full (choosing an option set per operation,
  `ClientOpt/UnnecessarilyRequired`) stays here.
- [x] F11, F20 (M2, ruling P12-c; done in M2c task 122, `f8fe0ebe`, `c923cca8`, 2026-11-07: tests set `testCredentialOptionNames` and `required_in_tests` options, and E2E case 4b now fails for a `multipleOf` its test value breaks): generated test clients set only required options, so a client whose
  credential options are all `nullable: true` sends nothing in its tests and every authenticated operation
  fails against the mock. Either fill one satisfiable alternative's options in the tests, as Stainless
  appears to (UNCONFIRMED), or refuse an all-nullable credential set.
  E2E case 4b (`test/e2e/m0-walking-skeleton.e2e.spec.ts`, a build whose test step fails) relies on this gap
  (it binds a nullable key so that lint passes and the tests send no credential): when this is fixed it needs
  a new trigger, such as a spec constraint Prism rejects (for example a `pattern` the placeholder test
  value cannot meet, once checked to lint clean).
- [x] F6 (moved from M1b): a parameter's own OpenAPI `deprecated`, on a Parameter Object or its schema,
  is not read (`IParameterModel.deprecation` is `null` for path, query and header parameters). The
  TypeScript form is F21's; how Stainless marks a deprecated query or header parameter is UNCONFIRMED.
  **Done 2026-11-08 (M2c task 115, `bf67998c`, `dc6a68c3`; OD-69):** the Parameter Object's own `deprecated` fills `IParameterModel.deprecation` and the params type tags it `@deprecated`. The TypeScript form stays UNCONFIRMED.
- [ ] F6: the response-kind check for a followed `$ref` is a heuristic, so a schema holding only
  `description` with `enum`, `format`, `additionalProperties` or `not` passes as a response (Task 41
  re-review).
- [ ] F13 (moved from M1b; task 43 paginates TypeScript): `x-stainless-pagination-property` keys other
  than `purpose` on a spec schema (`Config/NotYetHonoured`, Note); a method a scheme would page but
  whose response is unwrapped (`Config/NotYetHonoured`, ruling T43-a); the per-item `<Items>Page`
  alias; and `continue_on_empty_items` on an `offset` or `page_number` scheme with no stop field,
  refused with `Config/NotYetHonoured` (Error) at the key since the M1b final fix wave (I1): honouring
  it needs a stop rule Stainless documents.
  **Dated note, 2026-11-07 (M2a tasks 53–55):** the `<Items>Page` alias is done (task 54), and the F13
  `pagination` conformance row passes (task 55, F13 dated note). The spec-schema keys moved to an M3 row
  (OD-7). T43-a (M2-Q39) and the `continue_on_empty_items` stop-field refusal stay open here, owner F13.
- [ ] F7 (moved from M1b): the TypeScript naming overrides other than a declared model's `type_name`
  (`namingOverride`); a union all of whose variants TypeScript omits (`emptyUnion`); `param_model`'s
  conversion helpers ([Q29](../06-decisions/open-questions.md)); and a params form for
  `force_params_generation`, which is read but writes nothing (36-R1).
  **Dated note, 2026-11-08 (M2c task 116, `74d65d63`, `d1de62e6`; TS-4, TS-10, OD-60, OD-72), ticked in part:** `namingOverride` is re-owned to `F7 (phase 2)`. `emptyUnion` is no longer a blanket refusal: a holder that can be omitted is omitted, and an empty union in a position that cannot be omitted is refused, owner `F21 (phase 2)`. Still open and unassigned: `param_model`'s conversion helpers ([Q29](../06-decisions/open-questions.md)) and a params form for `force_params_generation`.
- [x] F35: a scalar composition that only a request body composes is not recorded by the test-value
  render (P5 fix, round 3). **Done 2026-11-08 (M2c task 124, `44c949c5`, `e2bafb4a`):** an unsatisfiable composition is a value with no derivation. The remaining `testValue` refusal is owned by `F35 (phase 2)` (OD-62).
- [x] F19 (formats): the `query_settings` formats `repeat`, `indices` and `dots` were refused with
  `Config/NotYetHonoured` since M1b task 38. **Done 2026-11-07 (M2a tasks 47 and 48, 52):** every format is honoured,
  the runtime's encoder sends each one (F19 dated note), and the `f19-*` conformance scenarios pass. A `content`-serialised
  query parameter is sent JSON-stringified since M2a task 50 (M2-Q46).
- [ ] F19 (still open): a header or path parameter serialised with `content` is still refused as
  `contentSerialisedParameter`; a JSON body with properties or composed models beside `additionalProperties`
  (ruling R34) is refused as `jsonBodyWithoutFields`, owner phase 2; cookie parameters, owner phase 2; and a list or
  object path parameter is refused as `pathParameterType`, owner M2. The whole-body and positional forms of M1b
  task 40 stay UNCONFIRMED (ruling M48).
- [ ] F8/F15 (M2): `x-stainless-param: false`, `Config/NotYetHonoured`; a request or success response media
  type `x-stainless-only` keeps from TypeScript, refused as `excludedMediaType` or `excludedResponseMediaType`.
  **Dated note, 2026-11-07 (M2b task 86):** not ticked. Both refusals still stand, now owned by `F15 (phase 2)`
  in the TypeScript writer's owner table.
  **Dated note, 2026-11-10 (M3 task 235):** `x-stainless-param: false` and a string that names nothing are re-owned
  to F8 (phase 2). Their meaning is cited, but no source shows a TypeScript form, so building one would invent it
  (see the [F8 page](../02-spec/f08-openapi-extensions.md)).
- [ ] F10–F19 runtime contract, F20 conformance suite, and F21 complete. That includes the `targets.node`
  alias (R17). **Dated note, 2026-11-06:** "enum output beyond M0's primitive" is stale and ticked off; M1b
  wrote enum output.
  **Dated note, 2026-11-07 (M2b task 86):** not ticked. M2b built F14, F15, F17 and the F20 command and matrix runner,
  but F20's acceptance 1, 2 and 5 and F21's close are open. Each item is on the
  [M2b close page](pending-work-m2b-close.md).
- [x] F18: the real `APIPromise` with `.asResponse()`/`.withResponse()`, and `_thenUnwrap` given the
  published body (task 19). **Done (M5c tasks 495 and 496).**
  **Dated note, 2026-11-07 (M2a close, task 56):** `.withResponse()` is proven against the reference SDK by
  parity case `wire.models.retrieve.raw-response` (client task 23). `.asResponse()` and `_thenUnwrap` have no
  recorded proof in this task, so the row stays open. Owner: F18, M2b with F14's streaming responses.
- [x] F34: an `api.md`/snippet writer that honours `IMethodModel.isDocumented` (M42). **Done 2026-11-08 (M2c task 129, `ca0cfa9f`, `0ab95756`):** `api.md` is written, and a `document: false` resource hides its sub-resources.
- [x] F35 completed. Make generated test values type-derived from examples, enums and formats. **Done 2026-11-08 (M2c tasks 123, 124 and 127; `2a1e3785`, `681513e2`, `44c949c5`, `d0775222`, `1b2ff643`):** examples come first, through the `$ref` chain (OD-57), and `f35-acceptance-1` to `-5` pass. Whether the three Prism `422` tests of the compile case (OD-51.5) are cleared is measured by the Task 138 benchmark ([M1b benchmark page](../07-implementation/phase-1/m1b-benchmark-v1.md)).
- [x] G47-I6, process control. **Done 2026-11-06 (M2a foundation task 6):** Prism is launched through
  `IProcessLauncher`, which is bound to `ChildProcessService`, so `stop` and `kill` tree-kill it.
- [x] `lint --watch --format jsonl`. Today `--watch --format json` is a usage error. **Done (M5c task 501).**
- [x] `Unsupported/ConstantNotEmitted` is reserved. Raise it once a target lacks `constants.package`. **Done (M5c task 498).**
- [x] F7 (M1b final review, row 16): a union normalizer V1 merges in one place may carry its overrides
  at a direct use elsewhere, so the merge's report says nothing carries them; for a `go`-only entry
  that is a harmless false Note (Task 33 re-review). **Done 2026-11-12 (M5c task 494).**
- [ ] F11 (row 21): the refusal of a misplaced `x-stainless-auth` key gives one generic message for
  `scheme_keyword` and `disable_base64`; name the key that is misplaced (Task 42).
- [ ] F6/F7 (row 25): a parameter's own `x-stainless-skip` is reported `Config/NotYetHonoured` rather
  than honoured; reported, not silent (Task 35).
  **Correction, 2026-11-06** (M2a foundation plan, Cross-plan assumption 1): none of the 60 lint Errors sits on a
  parameter. They are 37 skips on component-schema roots (36 `["terraform"]`, 1 `true`), 3 skips `true` on
  `allOf` entries, 1 skip `["terraform"]` on a request-body schema, and 19 deprecation messages on
  component-schema roots (56 component-root sites, 54 schemas). A parameter's own schema is still honoured by
  Task 9; the 11 `OAS/ExtensionMisplaced` Warnings are the parameter and operation placements.
- [x] F21 (row 44): the client methods `open`, `ping` and `close` are checked by text assertions only;
  add type-level or wire tests in a test-hardening pass (Task 40). **Done 2026-11-08 (M2c task 119, `e8ddcd59`):** they are type-checked.
- [x] Composition root (M1b final review M17, predates M1b) **(done: M5c task 505, already built in M17)**: `TransformTargetService` is built twice in
  `openapi.module.ts`, and `typescript.module.ts` and `artefacts.module.ts` each build a
  `ModelNamingService` apart from `sdk-model.module.ts`'s. Share one instance each.

- [x] F18, F21 (added 2026-11-07 by M2a task 57, from the client task 34 review, concern 3): the generated
  `index.ts` does not re-export `Logger` and `LogLevel`, as the reference SDK's `client.ts` does. The fix is
  `type Logger` and `type LogLevel` beside `type ClientOptions` in `ClientFileService.buildIndexFile`, plus a
  parity row. Owner: the M2c F21 surface-parity pass. **Closed 2026-11-07 (M2c task 118 fix round 1,
  ruling OD-56):** the premise was wrong. AN re-exports `Logger` and `LogLevel` from `client.ts` only; its
  `index.ts` does not (reference row AN-M2c 12). The generated client file re-exports both, as AN's does,
  and `index.ts` does not. No parity case was added: executable coverage of the root exports is assigned
  to `surface.check-2-diff` (M3).

### Deferred minors carried from M1a, by owner

Moved here from §0 at the M1b final review (row 58). Each names its owner.

- F4: multi-owner diagnostic categories take their first owner, so `Transform/*` is filed under F2
  instead of F5; `Config/NotYetHonoured` is raised once per occurrence, where one finding per
  extension with a count would be less noisy.
- F2: a JSON parse error with no V8 position falls back to 1:1; one misspelt `deprecated`-map key
  under a method gives up to four `Config/SchemaViolation` findings.
- F6: a repeated `unspecified_endpoints` entry for a configured endpoint warns once per entry;
  `listWrittenResources` does an O(n²) path-claim scan.
- F42: the remaining `workspace init` faults (`ENOSPC`, `EISDIR`, `ENAMETOOLONG` and `EBUSY` still
  exit 3, and the `rmSync` after a successful write is unguarded, review M3); a `.stainless/`
  directory created after `lint --watch` starts is not watched (M69); a workspace file's
  `stainless_config` outside the start directory goes unwatched when discovery refuses; mixed-separator
  and drive-letter-case Windows roots are not matched; the CLI reporter could name the actual cause of
  a failed target instead of hedging.
- F1: placed components are dropped when the root `components` section is not an object; odd
  component file names are not checked; the mapping-reference heuristic is UNCONFIRMED; Swagger roots
  lose YAML source key order; the remote-fetch timeout test covers only a stall before the response
  headers arrive; the `$ref` scan descends into example and default data.
- F8: extensions on security schemes, path items and webhooks are always reported as Notes;
  `x-stainless-naming` categories that are well-formed but unknown are carried unvalidated.
- F7: `ICustomCasingModel.snake` is unused by `toFileName`; for the 3.1 `type: [object, 'null']` plus
  `x-stainless-empty-object`, confirm the reader sets `isEmptyObject`; an empty-object parameter
  `$ref` that reaches a declared model through an undeclared alias loses its model name; `$client`
  methods are ignored for `Model/Recommended`.
- F21: the unmodelled-kind mapper is a two-way ternary.

---

## 3. Phase 1 · M3 — close the phase

- [x] The first public-surface parity check. Its reference is Anthropic (D27). **Done 2026-11-10 (M3 tasks 220 to 223d):** the [parity report](../07-implementation/phase-1/m3-parity-report-v1.md): 0 *fix* rows, six checklist rows hold, `surface.check-2-diff` passes.
- [x] The same build byte-identical on Windows and on Linux CI. **Done 2026-11-10 (M3 task 213, OM-14):** CI run 3's Linux manifest equals a local Windows manifest over 24 fixtures.
- [x] CI green on both operating systems. Make the phase gate pass, with each built feature at `status: built`.
  - CI half **done 2026-11-10 (M3 tasks 210 to 215, OM-14):** run 3 is green on ubuntu (Windows by the local pre-push check, by the user's cost decision).
  - Phase gate **done 2026-11-10 (M3 tasks 240, 241):** F15 is `built`, F20 and F21 own their open criteria in phase 2; `tools/check-phase-gate.py` reports no problems and blocks CI. Phase 1 signed off (D96).
- [x] F4's machine-applicable `fix` patch. It is the only thing holding F4 at `in-progress` (M74). **Done 2026-11-10 (M3 task 231, OM-4, OM-5):** minimal patch built; F4 is `built`.
- [x] Mark F3, F6, F7, F8 and F42 `built` once their remaining criteria pass. Each page says what is left.
  **Done 2026-11-10 (M3 tasks 234, 235, 240, 240b):** F3, F6, F7, F8 are `built`; F42 is `in-progress` with its open criteria owned by phase 2 (D95).
- [x] F13 (OD-7, added 2026-11-07 by M2a task 55): honour `x-stainless-pagination-property` keys other
  than `purpose` (`from_header`, `is_top_level_array`, `required`) on a spec schema. They raise
  `Config/NotYetHonoured` (Note) until then; the design needs a per-method schema overlay and a rule for an
  ambiguous wire-name match.
  **Done 2026-11-10 (M3 task 234, D86):** closed as config placement only; the spec-schema overlay is re-owned to F13 (phase 2).
- [x] Parity gate, M2 widening (added 2026-11-07 by M2a task 55 review): parity case `page-result` stays an
  expected failure because the derived parity `stainless.yml` has no `pagination` block, so the generated
  `models.list` returns the plain body where the reference SDK returns a `Page`. Once a scheme is derived,
  two more differences are expected to surface: the reference fills an absent `has_more` with `false`
  where the generated page keeps `null`, and the page's `options` object may not match key for key. Owner:
  the parity gate's M2 widening, not F13.
  - **Done, 2026-11-08 (M2c task 137, OD-75).** The parity `stainless.yml` now derives a `cursor` scheme `page`
    from the reference SDK's `Page` (`src/core/pagination.ts`), and `models.list` is `paginated: page`.
    `page-result` passes at `M2`, `options` included. Prism's example sets `has_more`, so the absent-`has_more`
    difference is not exercised. The parity tally is 49 passed and 3 skipped
    ([parity gate plan](../07-implementation/phase-1/parity-gate-plan-v1.md) §15).
- [x] F6, F21 (added 2026-11-07 by M2a task 56, from M1b Task 40 review minor 4): a renamed path field is
  untested in `request-entry.service.ts`'s
  `renderPath` value map. A positional path rename in the existing fixture would cover it. Not re-checked
  since the M1b review. Owner: the M3 test-hardening pass. (The F21 `open`, `ping` and `close` row it once shared is done, see above; clause dropped 2026-11-10, task 200.)
  **Done 2026-11-10 (M3 task 236):** the `archive(id)` test now compiles and runs against the stub server; `renderPath` was correct.
- [x] Parity gate (added 2026-11-07 by M2a task 56, OD-9): the M2a plan pages said the final tally was
  42 / 3. The run shows 43 passed and 3 skipped, and the pages now carry a dated note
  ([parity gate plan §13](../07-implementation/phase-1/parity-gate-plan-v1.md#13-amendments-during-m2a-2026-11-07)).
  The tally for the M2a to M2b integration is M2b task 86's (§14). Owner: M2b.
  **Done 2026-11-10 (M3 task 200):** the parity gate plan carries a dated tally in §13 (43 passed, 3 skipped), §14
  (M2b close, 39 passed, 3 skipped) and §15 (M2c, 49 passed, 3 skipped). The final M3 tally is recorded at M3 close.
- [x] F18 (added 2026-11-07 by M2a task 57, from the client task 34 re-review): log redaction is shallow.
  A redacted name nested inside a body object is not walked, and a query value in message text is caught only
  after a literal `?` or `&` (an encoded name is missed). Accepted as low risk. Owner: F18, the M3
  test-hardening pass.
  **Done 2026-11-10 (M3 task 236, OM-3):** nested bodies are walked to depth 8 and encoded names are matched in message text.
- [x] F20 (added 2026-11-07 by M2a task 57, from M2b task 85 concern 2): an enabled target with no writer
  (for example `python`) raises `Config/NotYetHonoured` for its block and skips it, so a typo inside it
  (`targets.python.optoins`) is not reported (P1). Owner: M3, under F20.
  **Done 2026-11-10 (M3 task 230):** the block Warning is raised and its children are walked, so a typo raises `Config/UndocumentedKey`; `kotlin-target.yml` stays clean.

- [ ] M2c carry-overs (added 2026-11-08 by task 139, from the controller carry-over and OD-59, OD-68, OD-71, OD-73, OD-74). Owner M3 unless stated:
  - `f34-acceptance-5` depends on a pre-seeded local pnpm store, on this machine partly seeded by the OD-73 incident fetch. M3 CI must seed the store from the lockfile, and the test should fail with a clear precondition hint when it is missing (task 134 review). **Done 2026-11-10 (M3 task 212).**
  - Prism needs Node 24.18.0 or later (OD-73); this machine has 24.16.0. An M3 environment item. **Done 2026-11-10 (D86):** Node 24.22.2, pinned in `.nvmrc`.
  - OD-71 known gaps: a 3.1 sibling `description` beside a `$ref` to a declared model is dropped, and only the first `$ref` hop is checked. Both are UNCONFIRMED follow-ups with no fixture. Owner: F21 (phase 2) (OD-76).
  - OD-59 follow-up: a header sent through an auth scheme (`x-api-key`) joins the client-managed rule once the derived parity config carries an auth block. M3 parity work.
    - **Done 2026-11-10 (M3 task 222).** The derived Anthropic configs carry a config-only auth block (`security_schemes.ApiKeyAuth`, root `security`, `api_key` bound), and a header an `apiKey` header scheme bound to a client option sends is client-managed. Left open: whether a bound `http` scheme's `Authorization` joins the rule (UNCONFIRMED; owner F11 (phase 2)); the reference's `authToken` option is a surface difference. **2026-11-10, fix round 1 (ruling OM-9):** under per-endpoint security the header is client-managed only on a method whose effective security names the scheme in some alternative; with the switch off it stays build-wide. See the [derivation log](../../test/parity/anthropic-0.85.0/derivation-log.md).
  - `docs.response_property` validation before build (Task 133b `response_property`; OD-74). **Done 2026-11-10 (M3 task 233)**: raises `ReadmeExample/UnknownResponseProperty`.
  - `readme.streaming.assign_to` is honoured (**done 2026-11-10, M3 task 233**). `readme.example_types` stays `Config/NotYetHonoured`, owner F34 (phase 2) (D86): no source shows its rendered section.
  - OD-68 option (b): a unique fixture build directory per conformance run, which would let e2e files run in parallel again (serial e2e costs 18 to 20 minutes). Changes D78's layout, so M3. **Done 2026-11-10 (M3 task 216, OM-15):** `conformance --isolated` is built; parallel e2e is not switched on (D88).
  - F20 acceptance 3 and 4: the task 87 report records no evidence for them. An evidence check (F20 page, M2b close part 2).
  - Test-file budgets (added 2026-11-10, task 222 review): `packages/targets/typescript/src/services/option-transports.acceptance.spec.ts` (805 lines) and `packages/sdk-model/src/services/method-parameter.service.spec.ts` (919 lines) are over the 800-line test-file cap. Split each. Owner: phase 2 (test hygiene). **Done 2026-11-10 (M5 task 504), no split needed:** the cap counts non-blank, non-comment lines (ESLint `max-lines`, `testBudget`), and the two files count 640 and 787, both under 800; the 805 and 919 were raw line counts. No other spec is over the cap.
  - Page budgets: [F21](../02-spec/f21-typescript.md) (393 lines) and [F35](../02-spec/f35-tests-and-mock-server.md) (397) are near the 400-line cap. Split each before the next M3 note. **Done 2026-11-10 (M3 task 200).**

---

## 4. Phase 2 — Python, Go and migration (v1.0 part 2)

The M5 build rows, the phase 3 re-check list and the M4 ticks are on [pending work: phase 2](pending-work-phase-2.md).
- [ ] F22 Python and F23 Go. The Go fields are carried model-only today (D31), and the per-target naming hook
  from M1b must exist first.
- [ ] F37 repo model and custom-code preservation:
  - `custom: true` becomes `keep_files` (F6 is held at `in-progress` for this);
  - the output-folder rule is relaxed (D37);
  - G53, the output-path edge cases.
- [ ] F9 is `built`; F38–F41 and F46 are `in-progress` (`check-phase-gate.py --closing 2`); phase 3 entries: [phase 2 list](pending-work-phase-2.md).
- [ ] **F15 (added 2026-11-08, M2c task 138 fix 3 review):** the TypeScript runtime ignores a
  multipart part's `encoding.contentType`. A required object part the spec encodes as
  `application/json` (Cloudflare Workers `metadata`) is sent as bracketed parts (`metadata[x]`), so a
  server reading one JSON `metadata` part rejects it; the endpoint tests of such an operation are
  generated skipped until then (`describeRenamedMultipartPart`). Whether Stainless JSON-encodes such a
  part is UNCONFIRMED.
- [ ] **F19 (added 2026-11-08, M2c task 138 fix 3 review):** a query parameter's own `style` and
  `explode` are not honoured when the spec leaves them at the defaults: under `array_format: comma`
  the SDK sends `{name}=a,b` although the default `style: form, explode: true` means one pair per
  item, so a server reading the default takes one item `a,b`. `Parameter/StyleNotHonoured` is raised
  only for a written `style`/`explode`. Tests avoid it by deriving a list instead of taking a
  multi-item example, and leave out (or skip on) a list whose `minItems` asks for two or more.
  Whether Stainless honours either is UNCONFIRMED.

## 5. Phase 3 — Studio (v1.0 part 3)

- [ ] F43 Studio (Postgres, with git winning on import).
- [ ] F44 language server. The F2 items owned by F44 are still open on F2's page.

## 6. Phase 4 — more SDK languages

- [ ] F24–F28 and F32.
- [ ] F36: code samples and docs integrations. It consumes the model's `snippets` and `examples` fields,
  which are carried with no reader today.

## 7. Phase 5 — non-SDK targets and docs

- [ ] F29 Terraform. It consumes the carried `terraform` fields. Terraform extensions on request-body
  properties raise `Config/NotYetHonoured` until then (M52).
- [ ] F30, F31, F33 and F45.

---

## 8. Project housekeeping (any time)

- [ ] The README and header licence wording.
- [ ] A trademark search for the name "stainlex", which is still a working title (D9–D18).
- [ ] Whether to keep or delete `.superpowers/sdd/` after each plan's final review.

## Related

- [Build order](build-order.md) — what each phase contains.
- [Phase 1 plan](../07-implementation/phase-1-plan-v1.md) — milestones M0–M3.
- [Open questions](../06-decisions/open-questions.md) — Q11–Q15.
- [M2b close: pending work](pending-work-m2b-close.md) — the items carried out of M2b, dated 2026-11-07.
- **Dated note, 2026-12-25 (D168).** The phase renumber (phase 3 is F30, F31, F36, F45, F47–F49; phase 4 is F43 and F44; phase 5 is F24–F28 and F32; phase 6 is F29 and F33) moves every row here that names `phase 3` as an owner to `phase 4`, except the Deno reconnect row of F21 (D115), which stays phase 3. The rows are not rewritten; each F-page's `open_in_later_phase` list and dated note is the current record.
