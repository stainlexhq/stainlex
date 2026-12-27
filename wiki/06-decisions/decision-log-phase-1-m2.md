---
title: Decision log — phase 1, M2
count: 37
date: 2026-11-06
---

# Decision log — phase 1, M2

These are the decisions about **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration, taken while planning milestone M2 of phase 1. They continue
the numbering of [decision log — phase 1](decision-log-phase-1.md), which holds D19–D59. That page was split
here to stay within the page budget.

The user approved the [M2 design](../07-implementation/phase-1/m2-design-v1.md) and its
[appendix](../07-implementation/phase-1/m2-design-appendix-v1.md) on 2026-11-06.
- **D60–D63** are the user's first rulings on the recon (M2-1 to M2-4).
- **D64–D78** are the answers to the builder check and the design's register (M2-5 to M2-12).
- **D79–D84** are the answers to the M2a decision batch (groups a, b and c) and the lane ruling, of 2026-11-06.
- **D85–D86** close M2 and approve the M3 design. **D87–D96** close M3 and phase 1 (the M3 decision log OM-1 to OM-16), signed off by the user on 2026-11-10.

`M2-Q<n>` cites the design's register (appendix §A). A*n* and B*n* are the recon ids it carries.

---

### D60 — M2 is three stacked milestones

Decided by the user on 2026-11-06 ([M2 design](../07-implementation/phase-1/m2-design-v1.md) §2, §4).

- **M2a, the runtime foundation:**
  - the quick wins and the F20 minimal harness;
  - the runtime restructure;
  - then F10, F12, F16, F11, F19, F13 and F18.
- **M2b, the new capabilities:** F15, F14 including WebSockets, F17, and the F20 completion with its CLI.
- **M2c, the complete TypeScript target:** F21, F34 and F35.
- This settles A2 (the minimal harness comes first). F18 lands in M2a, before F15 and F14, so B1 is met.

### D61 — The runtime-shape reference is Anthropic TS SDK 0.85.0

Decided by the user on 2026-11-06 (A1; design §2).

- The source installed at `node_modules/@anthropic-ai/sdk/src/` is the primary reference for runtime shape.
- lithic notes apply only where Anthropic has nothing: environments, `cursor_id` and webhooks.
- The pages that still name lithic-node v0.143.0 as the runtime reference are amended in M2a
  (design appendix §D).

### D62 — The runtime converges on the reference base-class shape first

Decided by the user on 2026-11-06 (A4, B2; design §5.1).

- The request logic moves into a client base class before F10, F11 and F12 are built.
- A runtime base-class template is spliced into the generated `client.ts`. D71 (below) sets its
  mechanism.

### D63 — WebSockets are built in M2b

Decided by the user on 2026-11-06 (B4), against the recommendation to defer them.

- F14 acceptance 5 is M2b scope for TypeScript.
- WebSocket defaults stay UNCONFIRMED. They are researched under D38 before the build (M2-Q24).

### D64 — The proof of M2 (M2-Q1)

Decided by the user on 2026-11-06 (design §9).

- **The gate:**
  - `stainlex conformance --target typescript` is green on Node 24, with the matrix gaps recorded;
  - the Anthropic 0.85.0 `tests/api-resources` compile case passes
    ([parity gate plan](../07-implementation/phase-1/parity-gate-plan-v1.md) §5).
- The Cloudflare benchmark is reported against ≤ 9 pruned methods, and is not a gate.

### D65 — F18-a lands inside the base-class restructure (M2-Q2)

Decided by the user on 2026-11-06, as recommended.

- The real `APIPromise`, with its props and controller, lands in M2a step 2b together with the base class,
  because the reference's `request()` returns one.

### D66 — Existing vitest acceptance tests become scenarios (M2-Q3)

Decided by the user on 2026-11-06, as recommended.

- `f11-acceptance-1` and `f13-acceptance-1..5` are re-expressed as conformance scenarios.
- The vitest specs stay as writer tests under non-acceptance names.

### D67 — The header merge order follows Anthropic (M2-Q4)

Decided by the user on 2026-11-06.

- The order is: idempotency, then platform headers, then auth, then `defaultHeaders`, then body headers, then
  per-request headers.
- Resource default headers go after the client defaults. That placement is UNCONFIRMED.
  - **Dated 2026-11-28.** In Go, a client options header beats a resource default header (A betafile.go:53-54), the
    reverse of this order. See the dated note under [D105](decision-log-phase-2.md).
- Anthropic's own `anthropic-version` and browser-access headers are not copied.
- F10 contract 7 is amended to match.

### D68 — Scenarios assert jitter bands (M2-Q5)

Decided by the user on 2026-11-06, as recommended.

- Exact-jitter checks stay in runtime unit tests.
- F12 acceptance 1 is reworded to "within the band".

### D69 — The conformance driver is a writer-kit port (M2-Q6)

Decided by the user on 2026-11-06, as recommended.

- `IConformanceDriver` lives in writer-kit, and the TypeScript writer emits its driver.

### D70 — Localhost-only conformance and the fixture run (M2-Q7)

Decided by the user on 2026-11-06, as recommended.

- Fixture hosts are `*.conformance.invalid`.
- The driver's `fetch` guard rewrites them and rejects any other origin, and the child gets a scrubbed env.
- Fixtures are compiled with the workspace `tsc`, offline, and run as a Node child process.

### D71 — `client-base.ts` is a typed code template with value slots (M2-Q8)

Decided by the user on 2026-11-06, superseding the rename-only template.

- The writer fills the template's named value slots from the SDK model, and writes the result at the top of
  the generated `src/client.ts`. The template is never shipped as its own file.
- The slots are listed in [design appendix](../07-implementation/phase-1/m2-design-appendix-v1.md) §E.
- Architecture v2 and code conventions §0 are amended to say that this one runtime file is templated.

### D72 — The runtime matrix (M2-Q9)

Decided by the user on 2026-11-06.

- Node 22 and Bun are installed locally.
- Node 18 and Deno are recorded as gaps until M3's Linux CI.

### D73 — Parameter-level extensions are M2a quick wins (M2-Q10)

Decided by the user on 2026-11-06, as recommended.

- Parameter `x-stainless-skip` (41 Cloudflare Errors) and `x-stainless-deprecation-message` (19 Errors) are
  honoured in M2a.
- **Correction (2026-11-06):** the label "parameter" is wrong. The lint at `2b24b94` places none of the 60
  Errors on a parameter. The 41 skips sit on component-schema roots (37), on `allOf` entries (3) and on one
  request-body schema; the 19 deprecation messages sit on component-schema roots. The parameter and
  operation placements are 11 `OAS/ExtensionMisplaced` Warnings, not Errors. The decision stands: the 60
  Errors are honoured in M2a, as [M2a foundation plan](../07-implementation/phase-1/m2a-foundation-plan-v1.md)
  task 9 scopes them (cross-plan assumption 1).

### D74 — Housekeeping and branches (M2-Q11)

Decided by the user on 2026-11-06. The branch base was changed by the user on the same day.

- `.superpowers/sdd/` is kept until the design is approved.
- The private real-API check runs at M2a start.
- `m2a-runtime` branches off `main` at `e73270d`, after PRs #1 and #2 were merged.
- `m2b-capabilities` stacks on `m2a-runtime`, and `m2c-typescript` on `m2b-capabilities`.
- The two-agent cap on parallel work is lifted.

### D75 — Where Anthropic evidence is recorded (M2-Q12)

Decided by the user on 2026-11-06, as recommended.

- Each Anthropic 0.85.0 read is recorded as a dated, paraphrased append to
  [TypeScript output observed](../03-stainless-reference/typescript-output-observed.md), citing the `src/`
  path and the version, before code relies on it.
- `wiki/99-method/raw/` is not modified.

### D76 — D2-a request and response variants are built in M2c (M2-Q29)

Decided by the user on 2026-11-06, following D64.

- The `X`/`XParam` variants are built in M2c, at about 6 days, so the compile case can pass.
- The compile case runs first in M2c, to measure the rest of the gap.

### D77 — Conformance scenarios use neutral names

Decided by the user on 2026-11-06, from the builder check.

- Scenario paths, options, arguments and request options use the config and wire spelling, snake_case as in
  `stainless.yml`.
- Each target's driver maps them through the SDK model's casing.

### D78 — Fixture SDKs' third-party dependencies

Decided by the user on 2026-11-06, from the builder check.

- `standardwebhooks` and `ws` are pinned devDependencies of `@stainlex/conformance`.
- Fixtures are built inside the workspace, so Node resolves those packages offline.
- The generated SDK still declares them as F21 requires (`ws` as a conditional peer, D23).

### D79 — The 15 register entries M2a depends on (M2-Q13 to M2-Q46)

Decided by the user on 2026-11-06, as recommended. Each is a row of the
[register](../07-implementation/phase-1/m2-design-appendix-v1.md); client and protocol tasks follow.

- **M2-Q13**: a config with no `environments` makes the SDK require `baseURL` or `<PREFIX>_BASE_URL` at
  construction, else `<Client>Error`; the `noEnvironment` refusal goes; spec `servers[0]` is unused.
- **M2-Q14**: F12 acceptance 6 is observed as a sibling surviving a 3 s delay and `X-Stainless-Timeout`
  `60` against `2`.
- **M2-Q15**: add `requestID`, read from `x-request-id` (UNCONFIRMED) through one runtime constant; the AN
  parity case is `needsRealConfig`.
- **M2-Q16**: per-endpoint security is O7's per-request `__security`, resolved by the client; the first
  satisfiable alternative wins and a pre-send error fires when none fits (both UNCONFIRMED).
- **M2-Q17**: all-nullable credentials: the model names one satisfiable alternative's options
  (`testCredentialOptionNames`); generated tests use them in M2c.
- **M2-Q18**: F19 acceptance 5's strict half does not apply to TS (F20 policy rule 5); the lenient half is
  tested.
- **M2-Q35**: the OAuth expiry test uses `expires_in: 31` against the 30 s skew (about 1.5 s real wait), no
  clock hook.
- **M2-Q36**: the token request is a form POST with HTTP Basic client authentication (RFC 6749 §2.3.1).
- **M2-Q37**: `nullable: false` means required; `isRequired = nullable !== true` is kept, with a recorded
  ruling.
- **M2-Q38**: the runtime's own query encoder takes `{arrayFormat, nestedFormat}`; `qs` is not vendored (the
  departure from O7's `internal/qs/` is UNCONFIRMED surface). **Superseded in part, 2026-12-05:** an SDK with a non-primitive query parameter vendors qs ([F19](../02-spec/f19-serialisation-and-presence.md)).
- **M2-Q39**: a paginated method with an unwrapped response stays refused (T43-a).
- **M2-Q40**: `readOnly`/`writeOnly` in shared declared models give one type with the property written
  optional; revisited with D76 in M2c.
- **M2-Q42**: `client_settings.response_headers` keeps `Config/NotYetHonoured` plus the D22 Warning.
- **M2-Q45**: a method's `default_request_options` is written as
  `{ …entries, timeout: 2000, maxRetries: 0, ...options }` in the generated call.
- **M2-Q46**: a schema-less JSON body is `unknown`; a `content: application/json` query parameter is
  JSON-stringified; `pathParameterType` stays refused.

### D80 — A null query value is sent as `key=` (PR-1)

Decided by the user on 2026-11-06, as recommended.

- A `null` query value is sent as `key=`, following Anthropic 0.85.0 and today's runtime.
- F19 contract 3 ("not sent") is amended. The amendment itself is made by protocol tasks 48 and 52.

### D81 — F12 contract 4 is kept (N11)

Decided by the user on 2026-11-06, as recommended.

- A server-requested delay is bounded 0–60 s, and `0` is honoured.
- Anthropic 0.85.0 honours any server delay and reads `retry-after` when `retry-after-ms` is `0`. The
  difference is recorded, because the contract rests on Stainless sources S21–S24.

### D82 — The other user-owned items of the M2a batch

Decided by the user on 2026-11-06, as recommended.

- **F-3, F-4, F-5** (foundation task 9): skip and deprecation reach a component schema through `$ref`, an
  `allOf` entry with `x-stainless-skip: true` is dropped, and a request-body skip applies per body field or
  to the whole-body parameter. Task 9's research step 9.0 (Cloudflare `cloudflare-typescript@6dbe1fc4`) may
  still overturn them.
  - **2026-11-06, F-4 overturned (ruling 9-a).** Step 9.0 read `cloudflare/cloudflare-typescript` at
    `6dbe1fc45b41f102e5edcd3630d6fd3e803552ce` (release v7.3.0). `access_created_at` and
    `access_updated_at` are `allOf` of a `string` entry with `x-stainless-skip: true` and a `$ref` to
    `access_timestamp`, and `access_service-tokens.last_seen_at` is the same shape written inline. In the
    SDK, `ServiceToken`, `CustomPage` and the groups type have no `created_at`, `updated_at` or
    `last_seen_at`, while `expires_at`, a plain `$ref` to the same timestamp, is present. So the entry is
    not dropped from the composition: the skip removes the whole composed schema, and the property using
    it is absent. Task 9 implements that (outside a declared model's own composition), keeps the list
    form on an `allOf` entry not honoured, confirms
    F-3 for a skip and a deprecation on a property and a lone `allOf` entry, and keeps F-5 UNCONFIRMED
    (its only instance is a `terraform` skip). Evidence: `.superpowers/sdd/m2a-foundation-plan-tasks-v1/task-9-research.md`.
- **PR-2**: an API key in a cookie, and cookie parameters, stay refused, owned by `F11 (phase 2)` and
  `F19 (phase 2)`.
- **N1**: `core/pagination.ts` ships in every SDK, as AN does; `PagePromise` is exported only when
  paginated.
- **N3**: `VERSION` is `runtime/src/version.ts`, `'0.1.0-alpha.1'`, until F37/F38 supply one.
- **N6**: `send_in_header`, `send_as_query_param`, `send_as_body_param` and `send_as_path_param` are written
  as `defaultHeaders`, `defaultQuery()`, a merged-under body value and an optional path argument
  respectively; each is UNCONFIRMED.
- **N7**: an environment URL `{var}` that no option fills is `Environment/InvalidURL` (Error).
- **N9**: the auth members (`authMembers`) live in `Base<Client>`, and the subclass holds only resources. This
  **amends** the sentence of [design §5.1](../07-implementation/phase-1/m2-design-v1.md) that says the
  subclass overrides `authHeaders`; appendix E and protocol X2 already read it this way.

### D83 — The builder's calls, recorded (12)

Recorded as D38-style rulings on 2026-11-06; the user accepted them as recommended.

- **F-1**: a missing toolchain (`tsc`, Prism) exits 1, like `MockServerStartException`, not 3.
- **F-2**: a test-value refusal names the real cause, in stainlex's own wording.
- **C-1**: `security-scheme-auth.service.ts` (227 counted) is split although outside R33's "within 5".
- **N2**: six extra template slots: `clientImports`, `environments`, `optionAssignments`, `defaultQuery`,
  `initialRetryDelay`, `maxRetryDelay`.
- **N4**: parity compares `<Class>/JS ` exactly and the version by presence.
- **N5**: the redaction list is a private static written by the `authMembers` fill; `formatRequestDetails`
  takes it as a second argument.
- **N8**: `default_request_options.timeout: null` is `Config/NotYetHonoured` (meaning UNCONFIRMED).
- **N10**: `@stainlex-slot` markers are scanned in the template only, before fills.
- **H-1**: `IConformanceDriver` gains `compileCommand`.
- **H-2**: the driver writes its report to a file, not stdout.
- **H-3**: `refuse` closes the connection without answering (FIN after the request head).
- **H-4**: the scenario schema is compiled with `ajv.compile<IScenario>()`.

### D84 — M2a runs in four parallel lanes

Decided by the user on 2026-11-06 ("4 lanes"). The 2-agent cap is lifted.

- **Foundation phase.** Lane A (main worktree): tasks 2, 3, 4, 5, 6, 7 in order. Lane B: task 8. Lane C: task
  9's research step 9.0 now, the implementation after task 4. Lane D: documentation (D79 onward and the M2a
  names page), then task 1.
- **After foundation.** Lane 1: harness, tasks 10–19. Lane 2: client, tasks 20–22, then 23–34 (23 onward
  after 19; 34 after protocol 45). Lane 3: protocol F19, tasks 49–51, then 47 and 48 (after client 22), then
  52 (after 19). Lane 4: protocol F11 and F13, tasks 40 and 41, then 42 and 43 (after client 26 and 52),
  then 44–46 (after client 29), then 53–55. Tasks 56–58 close the milestone, last.
- Each lane has its own worktree and branch. The controller integrates onto `m2a-runtime` by rebase and
  fast-forward after review, and runs `pnpm check` serially after each integration.
- Implementers run targeted tests only, because the Prism port 4010 is shared.

### D85 — M2 is closed and signed off

Decided by the user on 2026-11-08 ("Sign off and push"), on branch `m2c-typescript`.

- **Proof.** All M2a, M2b and M2c tasks are complete. At the final commit, every gate is green: check, unit
  3,520, e2e 176/176, parity at `m2` 49 passed, 0 failed, 3 skipped, and conformance 119/119 with no uncovered
  row (the [M2 proof](../07-implementation/phase-1/m2-design-appendix-v1.md)). The Cloudflare benchmark passes
  with no failed target and is recorded on the [M1b benchmark page](../07-implementation/phase-1/m1b-benchmark-v1.md).
  That run also closes M2a Task 58 and M2b Task 88. Its 23 not-yet-written methods are reported, not gated
  (D64); each has a phase 2 or M3 owner.
- **Decisions re-validated.** The user kept the controller's overnight calls, with their recommended options:
  - Generated-test examples are used only when they match their type exactly.
  - The test client sets every credential each written operation's security needs, a deliberate departure
    from Stainless's own Cloudflare tests (UNCONFIRMED whether its mock checks security).
  - The Prism-unservable test skips stay. The multipart part encoding is revisited in phase 2 under F15.
  - The earlier calls stand: the cloudforce-one refusals, Cloudflare's `query_`/`body_` keys with the correct
    wire names, the open README keys going to M3, and the derived parity pagination block.
- **Names.** Every M2c name is confirmed ([M2c names](../07-implementation/phase-1/m2c-names-to-confirm-v1.md)).
- **Not in M2.** F21 acceptance 3 and 4 are M3. Node 18 and Deno are recorded runtime gaps (D72).

### D86 — The M3 design is approved

Decided by the user on 2026-11-10, approving the [M3 design](../07-implementation/phase-1/m3-design-v1.md)
with its recommended options.

- **Environment.** Linux is covered by GitHub Actions: `m3-close` is pushed and a draft PR opened so CI runs.
  Local Node is 24.22.2, pinned in `.nvmrc`.
- **Scope.** Everything M3 owns. The phase gate covers every phase 1 feature: each ends `built`, or
  `in-progress` with every open criterion owned by a later phase, enforced by `tools/check-phase-gate.py`.
- **Builds.** The minimal machine-applicable F4 patch is built in M3.
- **Re-owned to phase 2, with no new read:** F15 NDJSON request bodies and `paginatedMultipartBody`, F14
  `webSocketPathParameter`, F34 `readme.example_types`, F13's spec-schema overlay, F20 acceptance 4 (F23),
  F7's `param_model` helpers and `force_params_generation`, F42 acceptance 1, and F21 acceptance 4 read
  against a migrated SDK (with `stainlex adopt`).
- **Parity.** `surface.check-2-diff` must pass, against Anthropic 0.85.0, with the TypeScript compiler API
  in place of api-extractor. The parity suite runs in CI on ubuntu.
- **CI.** Parallel e2e (OD-68 option b) lands after CI is first green. Only the aggregate `ci` job is a
  required check.

### D87 — CI runs on Ubuntu only and by hand only (OM-14)

Signed off by the user on 2026-11-10. Decided by the user on 2026-11-10 (each paid run counts); amends D86 and the M3 design §4.
- Build and unit, e2e and determinism run on `ubuntu-latest` only. The workflow has only `workflow_dispatch`.
- "CI green on ubuntu and windows" becomes "CI green on ubuntu, plus the local Windows pre-push check" (unit 3658, e2e 177).
- "Byte-identical on Windows and Linux" is proved by comparing CI's Linux manifest with a local Windows one (`tools/compare-determinism.mjs`): identical over 24 fixtures.
- **2026-12-27, amended by the user:** the repository is public, so GitHub's Windows runners are free. `windows.yml` runs the jobs of `ci.yml` on Windows every week on `develop`, on release branches and by hand, and compares the two manifests. A PR still runs on Ubuntu only.

### D88 — Per-run fixture isolation is built, parallel e2e is not (OM-15)

Signed off by the user on 2026-11-10. Amends D78 and OD-68(b).
- `stainlex conformance --isolated` builds fixtures in a fresh `.fixtures/run-<suffix>/` inside the workspace (D78's offline resolution holds) and removes it after the run. Generated `scripts/test` runs take turns on Prism's fixed port 4010 through a lock (4011).
- Removing `singleFork` is not merged: its verification run was killed by memory exhaustion. CI gets its speed from three shards. A per-run mock port is not built (no source for a changed `scripts/test`).

### D89 — The parity classification: build real gaps, measure the naming gap, re-own the rest (OM-10, OM-11, OM-12)

Signed off by the user on 2026-11-10. Applies the phase 1 plan's "measure the gap early" row.
- The 663 *fix* rows of the first diff are split: generator gaps are built (sub-resource re-exports, paging, runtime shape); the v1 naming gap is measured and its cheap patterns fixed.
- 284 "undeclared component" rows come from the derived config, not the generator. They are config input, owner the real Stainless config (phase 2, `stainlex adopt`). The free-form-object fix is not built (no evidenced rule).
- Re-owned to phase 2: per-resource method-name scope (F7; it would change D38 and the benchmark), the `ApiKeySetter` (F11), the `path` tag (F21).

### D90 — `surface.check-2-diff` is a must-pass case, and the last surface rows are re-owned (OM-13)

Signed off by the user on 2026-11-10. Amends the M3 design §3.1.
- After integration no *fix* row remains (parity report: 1706 rows, 1021 config input, 685 phase 2). The check passes and guards the classified list from now on; the rules are narrowed so a regression cannot be absorbed after a re-baseline.
- Amendment: page response field nullability was a writer bug (every field forced nullable), so it is fixed in M3, not re-owned.

### D91 — The F4 patch is minimal and the CLI result schema is version 2 (OM-4, OM-5)

Signed off by the user on 2026-11-10. Settles M3 design §6 item 3.
- Two codes carry a patch (`Config/DefaultApplied`, `Config/FatalNotSuppressible`); values are `{}` only; nothing applies a patch during a run and there is no `--fix` flag (phase 2, F42/F44).
- The v1 schema is closed, so a result with `patch` needs `cliResultSchemaVersion` 2. `patch` is printed only when non-null.

### D92 — Under per-endpoint security an auth header is client-managed only where the method's security names the scheme (OM-9)

Signed off by the user on 2026-11-10. Refines OD-59's follow-up. A method with `security: []` or another alternative keeps a declared header as a params field, so a required header is never dropped. With the switch off it stays build-wide.

### D93 — Two M3 "build" rows become refusals with a phase 2 owner (OM-1, OM-6)

Signed off by the user on 2026-11-10. Amends M3 design §3.3.
- `webSocketTypeNameClash` stays a refusal (owner F14), like the rest of its family; no source shows the renaming rule.
- `streamingMethodShape` and the WebSocket-upgrade OAuth2 401 replay go to F14 (phase 2).

### D94 — Deeper log redaction is a stainlex addition (OM-3)

Signed off by the user on 2026-11-10. Anthropic 0.85.0 redacts header values only; stainlex also redacts query and body names, walks nested objects and arrays to depth 8, and writes a deeper subtree as `***`. Depth 8 is stainlex's choice, recorded on F18 as a divergence.

### D95 — "Built" follows ruling M74 (OM-7)

Signed off by the user on 2026-11-10. Settles M3 design §3.5. A page is `built` when every criterion it owns passes; leftovers owned by phase 2 or another feature do not hold it back. F3, F4, F6, F7, F8, F10 to F14, F16, F18, F19, F34 and F35 are `built`; F42 stays `in-progress` with owned entries.

### D96 — Phase 1 is closed

Signed off by the user on 2026-11-10. **Phase 1 is closed.**
- **Proof.** See the [M3 proof](../07-implementation/phase-1/m3-design-v1.md) (section 8): parity and `surface.check-2-diff` pass; CI runs 3 and 4 are green on ubuntu; the local Windows check is green; the determinism manifests match over 24 fixtures; the runtime matrix is recorded in CI run 4 (Node 24, Node 22 and Bun 120/120, Node 18 112/120, Deno 0/120, the gaps owned by F21 acceptance 1 in phase 2); every M3 row is built or re-owned.
- **Gate.** `tools/check-phase-gate.py` passes with no problems and is a blocking CI step. Every phase 1 feature is `built`, or `in-progress` with each open criterion owned by a later phase (F20 and F21).
- **Decisions.** D87 to D95 are confirmed with this entry, and the [M3 names](../07-implementation/phase-1/m3-names-to-confirm-v1.md) as proposed (`--isolated` kept).
- **Node floor.** Generated TypeScript SDKs support Node 20 and later, the floor Anthropic 0.85.0 and lithic-node state; it amends F21's Node 18+ default and acceptance 1, and the runtime matrix runs Node 20 in place of Node 18. Node 20 has the global `File`; the two browser WebSocket scenarios need the global `WebSocket` of Node 22, so they stay owned by F21 acceptance 1 (phase 2) until a matrix run on Node 20 is recorded.
- **Not in phase 1.** Everything re-owned to phase 2 (the parity report's phase 2 rows, F15 NDJSON, F14 WebSocket path parameter, F34 `example_types`, F13 spec-schema overlay, F21 acceptance 4 with `stainlex adopt`).
