---
id: F21
title: TypeScript target status notes
status: notes
area: target
phase: 1
depends_on: [F21]
stainless_keys: []
---

# TypeScript target status notes

Dated status notes, rulings and fix rounds moved out of [TypeScript target](f21-typescript.md) on 2026-11-10 (M3 task 200) to keep that page under the 400-line budget. Words such as "above" in these notes refer to the main page. Front matter and `stainless_keys` stay on the main page.

**M0 status** (2026-10-29, `in-progress`). Rulings G*n* are in
`.superpowers/sdd/m0-generation-plan-v1/progress.md`.
- **Built:** `TypeScriptWriter`, its runtime files, the client, resource and type files, and Prettier
  formatting in-process. The runtime files are written fresh to lithic-node v0.143.0's public surface,
  not copied from it (G20); `src/core/api-promise.ts` is a plain `Promise` subclass until M2 (G23).
- **Parity divergence.** Generated tests import the client from `../../src/index`, not by package name,
  because the writer cannot see `package_name`. Target knowledge that sits in core and artefacts is
  reworked in the first M1 tasks (G47).
- **Pending confirmation.** The generated-file header,
  `// File generated from our OpenAPI spec by stainlex <version>.`, has no cited source and awaits the
  user's confirmation of its wording.

**M1b status** (2026-11-03, task 37, parameters from several locations). A params argument is named
`body` or `query` when every field travels there, as before, and `params` when its fields travel in
more than one place or any of them builds the path. A `params` argument is destructured in the
method (`const { customer_id: customerID, dry_run: dryRun, ...body } = params;`): path fields build
the path, query fields go in `query: { … }` and the rest is the `body`; with no body the rest is the
`query`; a params argument none of whose fields is required is read as `params ?? {}`. The
destructured key is the wire name and its local is the camelCased name the path template uses.
Each field's doc comment starts with `Path param:`, `Query param:` or `Body param:` when the object
mixes locations, followed by the description in the reference SDK
([observed](../03-stainless-reference/typescript-output-observed.md), AN). The SDK model carries no
parameter description yet, so the comment is the prefix alone: that bare form is not observed,
UNCONFIRMED (D38). A params field that would be a reserved word or a name the method already uses
(`params`, `options`, `body`, `query`, a positional parameter, another field's local) as its
destructured local is refused (`Unsupported/NotYetWritten`, owner F21 (M2)), not renamed: how Stainless
renames it is UNCONFIRMED (D38). A cookie parameter is still refused
(`Unsupported/NotYetWritten`, owner F19 (phase 2)). A header parameter is written (task 49).

**M1b status** (2026-11-03, task 43, pagination). Departures from the reference SDK's public
surface (`@anthropic-ai/sdk@0.85.0`), each forced by stainlex's own runtime:
- `<pkg>/core/pagination` holds `AbstractPage`, `PagePromise` and `PageRequestOptions` but not the
  per-scheme page classes, which the reference keeps there. The runtime owns that file (ruling R25),
  so the classes are generated into `src/pagination.ts`, which re-exports `./core/pagination`:
  `<pkg>/pagination` matches the reference's (ruling T43-b).
- `core/pagination.ts` also exports `PageConstructor`, the constructor type of a page class, which
  the reference spells `new (...args: any[]) => PageClass` inline.
- `APIResponseProps`, `sendRequest` and `defaultParseResponse(props)` live in
  `internal/request-options.ts`, where the reference keeps `defaultParseResponse(client, props)` in
  `internal/parse.ts`; stainlex has no `parse.ts` yet.
- A generated page constructor takes `body: unknown` and casts it; `PagePromise` sets
  `Symbol.species` to `Promise`, because the runtime's `APIPromise` is executor-based; `has_next_page`
  is checked in `nextPageRequestOptions()`, so `getNextPage()` raises on the last page (F13 contract 4).

**M1b status** (2026-11-04, task 48). M1b wrote in TypeScript the shapes its plans name (tasks 26–44), bar those its rulings moved to M2:
enums, unions, compositions, params models, index signatures, sub-resource models, naming overrides,
the array suffix, deprecation, target inclusion, parameters from several places, query styles,
presence extensions, whole bodies, authentication, pagination and spec-respecting test values. The
acme M1 fixture's `stainless.yml` builds with no Error, compiles under the SDK's flags and as a
plain-`strict` consumer (ruling R35), and its generated tests pass against Prism (`test/e2e/m1b-real-apis.e2e.spec.ts`). The
Anthropic 0.85.0 parity cases pass (40 passed, 2 skipped; task 45). No unwritable-shape kind is owned
by M1b any more, checked for every kind by `unwritable-shape-owners.constant.spec.ts` (ruling R29).
Task 48 wrote the last one, a declared model whose schema is another model, as a type alias
(UNCONFIRMED, D38, [Q33](../06-decisions/open-questions.md)), and removed the `nonObjectModel` kind. Left for M2: none of acceptance 1–6
is claimed yet; the shapes refused with owner F21 (M2) (`httpMethod`, `unsafeLocalName`,
`intersection`, `hiddenModel`, `excludedModelUsed`, `filePathCollision`, `clientMemberCollision`,
`nestingDepth`); and parameter descriptions after the `Path param:` prefix ([pending work](../05-roadmap/pending-work.md) §2).

**M1b close, review** (2026-11-04, task 48 fix round 1). A type alias cycle between declared models
(`type A = B; type B = A | null`, TS2456) is refused as `aliasCycle`, owner F21 (M2), name to confirm.
The lone-`allOf` alias form waits on the user's choice ([Q33](../06-decisions/open-questions.md)).

**Ruling 2026-11-05** (M1b names page, [D57](../06-decisions/decision-log-phase-1.md)). The kind
`unsafeLocalName` is split: it keeps a reserved or already used local name, and the new
`duplicateParamsField` takes two params fields of one name. Both are owned by F21 (M2), so the list of
F21 (M2) shapes above gains `duplicateParamsField`. In the second split the same day, `intersection`
keeps `allOf` parts that declare one property with different types, and the new
`indexSignatureConflict` takes a property or signature that does not fit a composed model's index
signature, and extra properties beside a part no object can merge. It is owned by F21 (M2), so the
list also gains `indexSignatureConflict`.

**2026-11-05 (D2, T2 and T3): request types.** Two changes to the TypeScript public surface (P2), both
from the SDK model:
- A params type, and the inline types nested in a request body, leave out a property marked `readOnly`
  in an inline `allOf` entry beside its `$ref`, as [F19](f19-serialisation-and-presence.md) rule 7 says;
  before, such a field was a required member (`id: string & string`). A `readOnly` reached only through
  a `$ref`'s target does not remove the field (ruling 2026-11-05, fix round 1). See the F19 note of the
  same date.
- A property a `required` names is now required (`?` dropped) when the `required` sits beside a lone
  `allOf` entry, beside a `oneOf` or `anyOf` (on every object variant, or the one entry it collapses
  to), or in a `$ref`'d `allOf` entry while another entry declares the property. A `required` name no
  entry declares adds no property (ruling 2026-11-05). Both readings are stainlex's own, UNCONFIRMED
  against Stainless. When the entry or a variant is a declared model or a shared type (normalizer V2),
  its type is unchanged: a use is written `Model`, and a declared model that is such an `allOf` stays
  D56's alias `type X = Model` (`| null` when nullable). Only the test value requires the names of it
  (fix rounds 1 and 2, I4 and N1).

**2026-11-06 (D5, T12 and T13): `Accept` and empty JSON bodies.** Both rules are stainlex's own,
UNCONFIRMED against Stainless.
- **`Accept` (T12).** A method whose success media type is not `application/json` in essence, such as
  `application/scim+json`, sends that media type, as the spec writes it, in `Accept`. It is merged under
  the caller's headers with `buildHeaders`, as the 40-R2 `Accept: '*/*'` is, on plain and paginated
  calls alike. Before, it sent the runtime default `application/json`, which a mock serving only
  `application/scim+json` refused with 406 (benchmark: "Unable to find content for application/json").
  The 40-R2 case still sends `*/*`. The `Content-Type` of such a body is still `application/json`,
  which Prism accepts.
- **Empty JSON body (T13).** The runtime's `parseResponse` resolves a JSON response to `undefined` when
  its `content-length` is `0` or its body is empty, instead of failing in `response.json()`. The exact
  code of Stainless's published runtime is UNCONFIRMED.

**Status note, 2026-11-06 (M2a step 0, D61).** The runtime reference is now **`@anthropic-ai/sdk` 0.85.0**,
not lithic-node v0.143.0, at three places on this page: the package layout ("matching lithic-node at v0.143.0"),
acceptance 3 (the structural checklist against lithic-node v0.143.0 and anthropic-sdk-typescript) and the M0
status line ("written fresh to lithic-node v0.143.0's public surface"). The layout and the checklist are read
against Anthropic 0.85.0; the M0 status line records what M0 did and stays as written. Evidence:
[TypeScript output observed](../03-stainless-reference/typescript-output-observed.md#m2a-runtime-evidence-2026-11-06).

**Status note, 2026-11-07 (M2b task 84, MB-15, D72).** The TypeScript runtime and driver were run on Node
22.23.4 and Bun 1.2.19 through `stainlex conformance --runtime`: **15/15 scenarios passed on each**, with no
failure and so no runtime fix needed. Node 18 and Deno are gaps until M3 (D72). The runtime-by-scenario record
is on [F20](f20-target-contract.md); the matrix covers only the scenarios that exist now (`escapeHatches`,
`harness`, `serialisation`), and it widens as the M2b feature tasks add the other rows.

**Status note, 2026-11-07 (M2c task 103, acceptance 5).** `targets.node` is read as `targets.typescript`.
Config validation renames the block after the schema passes and raises `Migration/DeprecatedTarget`
(Warning) at `targets.node`. When `targets.typescript` is also set, the same code is raised as a Fatal at
`targets.node`, nothing is renamed, and the run stops before the SDK model. `targets.node` and
`targets.node.package_name` are honoured. The block's other keys keep their owners' findings, judged as
their `targets.typescript` twins': `publish.npm` stays F39's and `options.mcp_server` stays F31's. The
unhonoured-key report reads the `node` name as `typescript` through `nodeTargetSynonyms`, which moved from
sdk-model into config. `targets.node.options.browser.state` moves to task 117 with the browser guard
(controller amendment 2).

The block's `edition` is not carried over. `node.2025-10-08` is not a `typescript` edition, so the target
resolves to the oldest `typescript` edition. Whether Stainless's `node` target built anything different is
UNCONFIRMED ([compatibility mode §5](../04-migration/compatibility-mode.md)). `test/e2e/m2-typescript-target.e2e.spec.ts`
builds the acme M1 fixture under each name. Every file is byte-identical except one line: the `.stats.yml`
`config_hash`, which hashes the config file's own bytes (D24).

**Status note, 2026-11-07 (M2c task 104, M2-Q34).** A missing `package_name` is now a config error, not a
shape the target cannot write. The schema requires `targets.node.package_name` unless the target is
skipped, as it already did for `targets.typescript`. The finding is `Config/SchemaViolation` (Error) with
key path `targets.node.package_name`, located at the `targets.node` line. The `noPackageName` unwritable-shape
kind and its F34 owner entry are deleted. Writers are picked only from the config's enabled targets, so no
config without `targets.typescript` or `targets.node` writes TypeScript (conformance builds from its own
`stainless.yml` too). Two guards stay as internal faults: the artefacts' `MissingPackageNameException`
and the endpoint test file's `UnwritableSdkModelException`, because no user input reaches either one.

**Status note, 2026-11-07 (M2c task 103, fix).** A `targets.node.edition` is still not carried over, but
it is no longer dropped silently (P1). The `Migration/DeprecatedTarget` Warning names the value, for
example "…read as targets.typescript, without its edition node.2025-10-08", and the fix asks the user
to delete it. The edition mapping itself stays UNCONFIRMED.
**Status note, 2026-11-07 (M2b task 87, MB-15, D72).** The matrix was rerun with all 117 scenarios and all 12
rows covered. Node 22.23.4 passed 117/117. Bun 1.2.19 passed 112/117 at first: Bun's built-in `ws` passes a
close reason as a string, so four websocket scenarios failed. `e66d194` fixed that in `internal/ws/node-socket.ts`
and Bun then passed 116/117. The one left, `uploads/f15-acceptance-5`, is a 32 MiB streamed download that stalls
after its first 64 KiB on Bun. Its cause is not found; owner: the M3 runtime-matrix work (D72). Node 18 and Deno
are gaps until M3. The full table is on [F20](f20-target-contract.md).

**Status note, 2026-11-07 (M2c task 117, acceptance 6; M2-Q26, TS-9).** The browser guard is built.
- `targets.typescript.options.browser.state`, `.message` and `.headers` are honoured, and so is
  `targets.node.options.browser.state`, through its `targets.typescript` twin once the node target is renamed
  (task 103). The SDK model holds them as `IClientModel.browser`. Unset is `disallow` (M2-Q26).
- `disallow` writes a private `#assertBrowserAllowed()` that the constructor calls; in a browser-like
  environment it throws `<Client>Error` with `message`, or stainlex's own text naming the risk (UNCONFIRMED:
  Stainless's default text is not known, and the reference SDK's is not copied). `dangerous_allow` adds the
  `dangerouslyAllowBrowser` option, and the check passes when it is `true`; the option is read from `opts`, so a
  `withOptions` copy keeps it. `allow` writes no check, no option and no import.
- Browser-like means a `window` holding a `document`, and a `navigator`, read on every call by the runtime's
  `isRunningInBrowser` (`internal/detect-platform.ts`). Node 21+'s `navigator` alone, and Deno 1's `window`
  without a `document`, are not browser-like.
- `headers` are sent only from a browser-like environment, as one spread after the platform headers in the
  client's own group, whatever `omit_stainless_headers` says. A default header or header option of the same
  name, written after it, wins (OD-24; UNCONFIRMED). A value that is not a string is `Config/NotYetHonoured`.
- Where `dangerouslyAllowBrowser` sits in `ClientOptions` is UNCONFIRMED: it follows the per-SDK options and
  `baseURL`, while the reference SDK declares it after `defaultQuery`.
- Proof: scenarios `client/f21-acceptance-6` (fixture `browser`) and `client/f21-browser-dangerous-allow`
  (fixture `browser-dangerous-allow`, name UNCONFIRMED), through the harness extension `client.browserLike`;
  and `browser-guard.acceptance.spec.ts`. The Anthropic parity config states `dangerous_allow`.

**Status note, 2026-11-07 (M2c task 120, acceptance 1; D72, TS-13).** The runtime matrix was rerun on task 105's
dual ESM/CommonJS build, through `stainlex conformance --target typescript --runtime <executable>`, one runtime
at a time. The suite now holds 119 scenarios (117 at M2b task 87; M2c added two). Nothing was installed or fetched.
`f21-acceptance-1` in `test/e2e/m2-typescript-target.e2e.spec.ts` records one entry per runtime, a gap when it is
absent, and asserts only that Node 24 (the runtime stainlex runs on) fails nothing (D64).

| Runtime | Passed | Failed | Cause |
|---|---|---|---|
| Node 24.16.0 (default) | 119 | 0 | none |
| Node 22.23.4 (nvm) | 119 | 0 | none |
| Bun | not run | not run | gap: not on `PATH`; M2b's 1.2.19 install is gone from this machine |
| Deno | not run | not run | gap: not on `PATH` |
| Node 18 | not run | not run | gap, as before |

No scenario regressed against the CommonJS-only build: Node 22 held 117/117 and now holds 119/119. The Bun
`uploads/f15-acceptance-5` stall (32 MiB download, owner M3) cannot be re-measured here, so it stays open. Bun,
Deno and Node 18 are held for M3's Linux CI (D72). No core change was made: the driver's compile step
was not extended to offer the ESM build, because no runtime that needs it (Deno) was present.

Flake note, same date: an earlier run of the same matrix, taken while other lanes loaded the machine, failed
3 scenarios on Node 24 (`f18-acceptance-1`, `f18-acceptance-4`, `harness-smoke-1`) and 1 on Node 22
(`f19-acceptance-1-b`). All four pass when rerun alone and the full matrix then passed 119/119 on both, so the
cause is load, not the dual build. The failure text was not captured on that run; the record now keeps it.

**Fix round 1, 2026-11-07 (M2c task 120).** The matrix code moved to `test/e2e/e2e-runtime-matrix.ts`. The rules:
- A timeout, an exit other than `0` or `1`, or output that is not a conformance result, on Node 22, Bun or Deno,
  is recorded as that runtime's `error` and never thrown, so it cannot fail the Node 24 gate (D64). Each full
  run has a 600 s ceiling (it was 240 s).
- The gate is Node of the running major alone, and it asserts an empty `failures` list, so the failure text shows
  in the message. A Node scenario that fails the first pass is rerun once on its own through `--scenario`. If it
  then passes, it is recorded as `flaky` with the first failure's text and does not fail the gate. If it fails
  again, the gate fails.
- Each run writes `matrix.json` to its own `mkdtemp` directory, `test/e2e/.tmp/m2-typescript-target/f21-acceptance-1-<random>/`,
  and the test prints the path. The directory is kept (git-ignored scratch) because the record is the run's evidence.
- Node 22 is found only through nvm-windows (`NVM_HOME` or `%LOCALAPPDATA%` + a backslash + `nvm`), so on Linux it
  is a recorded gap until M3 gives it a lookup.

**2026-11-08 (M2c task 116, status note): the "F21 (M2)" kinds are re-owned to phase 2.** M2 closes with these
shapes still refused as `Unsupported/NotYetWritten`; no source shows what Stainless writes for any of them, so
each keeps its refusal (P1) and waits for F21 in phase 2. Each is UNCONFIRMED (D38). Where a line above says
"owner F21 (M2)", read "F21 (phase 2)":
- `httpMethod`: a verb the client has no helper for.
- `unsafeLocalName`: a params field or argument with a reserved or reused local name (the `body` collision is
  separate and is written).
- `duplicateParamsField`: two params fields of one name that no rename separates (a query and a body field of
  one name are keyed apart already, TS-3).
- `intersection`: `allOf` parts that declare one property with different types.
- `indexSignatureConflict`: an index signature no widening satisfies. Cloudflare's 9 findings over 6
  cloudforce-one tag-category methods all reach `cloudforce-one-events_FieldDefinition.element`, an object with
  `additionalProperties: true` beside an `allOf` of its own recursive `$ref`. The pinned read (6dbe1fc4) holds no
  cloudforce-one resource, so no reference form exists to copy (OD-60).
- `aliasCycle`, `hiddenModel`, `excludedModelUsed`, `filePathCollision`, `clientMemberCollision`, `nestingDepth`:
  the layout and naming shapes TS-4 lists.
- `fileInDeclaredModel` goes to F15 (phase 2): typing the file as `Uploadable` inside a declared model was not
  attempted, and no source shows how Stainless writes a declared model that holds an upload.
- Name collisions: `Errors`, `JSONLDecoder` and `Stream` join the reserved type names, so a nested type never
  takes one, and a model or top-level resource named `Errors`, `JSONLDecoder`, `Stream` or `VERSION` is refused as
  `clientMemberCollision`, because the client file imports each of those names.
- A union that loses every variant to the `typescript` target is no longer refused: its holder (a property, a
  body field or a union variant) is omitted from the written model like an excluded member
  (`MemberExclusionService`). The kind `emptyUnion` is deleted. No observed instance exists.

**2026-11-08 (M2c task 116 fix round 1, OD-72): empty unions are omitted where a holder can be omitted, refused where not.**
This corrects the 2026-11-08 task 116 note above, which said the kind `emptyUnion` was deleted.
- A property, body field, parameter or union variant whose union loses every variant to `typescript`, or a list of
  such unions, is omitted from the written model, as an excluded member is.
- Where nothing can be omitted (a response type, `additionalProperties`, an unmerged part, or a declared model that is
  a union), the shape is refused as `Unsupported/NotYetWritten` of kind `emptyUnion`, owner F21 (phase 2), and is
  never written as an empty or stray `|` type (P1). No source shows what Stainless writes there (UNCONFIRMED, D38).
- A model or top-level resource named `Errors`, `JSONLDecoder`, `Stream` or `VERSION` is refused as
  `clientMemberCollision` with the text "collides with a runtime export of the SDK". It is refused wherever it is
  declared, whether or not that layout imports the name: conservative, UNCONFIRMED.

**M2c status (2026-11-08).** Branch `m2c-typescript`; the notes above for tasks 103, 104, 116, 117 and 120 are not repeated. Hashes are lane commits (the ledger `m2c-typescript-plan-v1/progress.md` gives merges; `task-NNN-report` is under `.superpowers/sdd/m2c-typescript-plan-tasks-*-v1/`).
- **Built.** Evidence rows and the Anthropic compile case (tasks 100, 101; OD-45, `1f7140c5`, `2d15160d`); packaging, `packageManager` and `MIGRATION.md` (105 to 107; `ec61fa5b`, `4c53dbfa`, `3314a183`, `b316d254`); `ModelWireUse` (108; OD-54, `07de5248`); `<Name>Param` variants (109; OD-58, `f16cc8fd`, merged `a6e930d9`), their index re-exports, nested namespaces and alias form (110; OD-64, `67992ff6`, merged `179b7ae2`); whole-body params (111; OD-55); `query_<name>` and `body_<name>` keys (112; OD-66, `de5f0724`, CF refusals 26 to 23); parameter descriptions as `<Location> param: <description>`, bare `<Location> param` without one (114; OD-67, OD-71, `25222189`); root exports and the client namespace, `Logger` and `LogLevel` from `client.ts` only (118, 119; OD-56, `ebe63e5b`).
- **Compile case at zero errors (task 135; OD-59).** 27 errors to 0 over 9 files, now must-pass (parity 49 passed, 3 skipped); `path` request option, `internal/builtin-types`, and a header the client always sends is left out of params (`c910a330`). Excluded: `MessageStream`, `BetaMessageStream` (TS-1), `completions` (OD-51.1).
- **Acceptance.** 1 partly met (Bun, Deno, Node 18 are M3 gaps, D72); 2 met (`f21-acceptance-2`); 3 and 4 not in M2c (M3, task-140-brief); 5 met (`m2-typescript-target`); 6 met (`client/f21-acceptance-6`). Proof run and benchmark: [parity gate plan](../07-implementation/phase-1/parity-gate-plan-v1.md) §15 and [M1b benchmark page](../07-implementation/phase-1/m1b-benchmark-v1.md).
- **UNCONFIRMED** (stainlex's own readings): the `node` target and edition mapping (103); the browser guard's message and placement (117); `tsc-multi`, `dist-deno`, `fix-index-exports` (105); `$client` types in the client namespace (118); task 111's forms; task 108's walk rules; task 112's wire form, where Cloudflare sends the prefixed body field and stainlex sends the plain name (OD-66); OD-59's client-managed header; the Cloudflare `tag_category` cause (OD-60).
- **Re-owned.** OD-60 (113) and task 116's kinds are above; OD-62 (139a, `08e048be`) names no F21 kind. **Open:** acceptance 3 and 4, `enable_treeshaking`, the deprecated-parameter form (OD-69), NDJSON bodies (task-140-brief); Bun, Deno, Node 18 and the Bun `uploads/f15-acceptance-5` stall (D72); a header sent by an auth scheme (`x-api-key`) stays a params field until the parity config has an auth block (OD-59 follow-up, M3); names awaiting the user: `ModelWireUseService`, `wireUse`, `toParamVariant`, `isPropertyWritten`, `resolveFieldScope`, `findModel`, `paramVariantTypeNameClash` (OD-58), `ParamsFieldNamingService`, `TestValueListService`; `client-file.service.ts` is at 297 of 300 lines (task-118-report).

**Status note, 2026-11-10 (M3 task 223b; OM-10, OM-12).** The runtime follows the published 0.85.0 shape in more places (TypeScript output observed (continued), AN-M3 1–9): `static toFile` on the client, `FilePropertyBag`, the `BunFile` upload type, `RequestOptions#method`, the inline request shapes, five new `internal/` modules (the utils barrel, `bytes`, `path`, `stream-utils` and `shim-types`), and an always-written `resources/top-level.ts`.
This is a **type-only break for an SDK generated at M2 when it is regenerated**: the runtime no longer exports `ParseResponse`, `APIResponseWithData`, `FinalizedRequest`, `RequestTarget` or `FileOptions`, and the `APIUserAbortError` and `APIConnectionTimeoutError` constructors take `{ message?: string }`, which under `exactOptionalPropertyTypes` no longer accepts an explicit `undefined`. Both match the reference SDK, and no runtime behaviour changes. The `path` tag ships but resources keep `encodeURIComponent`; switching is owned by F21 (phase 2), per OM-12.

**Status note, 2026-11-10 (M3 task 223d; OM-10 to OM-12, D86): acceptance 3 met, acceptance 4 re-owned.**
- **Acceptance 3's structural checklist holds** against `@anthropic-ai/sdk` 0.85.0 (the runtime reference since
  D61): all six rows hold (layout, client, error classes, paging, raw response, per-call options).
  `surface.check-2-diff` passes with 0 *fix* rows in 1706 classed differences (1021 config input, 685 phase 2;
  ruling OM-13 re-owned five rows, and its amendment had the page nullability fixed), so it is due at M2 and must
  pass. The record is the
  [M3 parity report](../07-implementation/phase-1/m3-parity-report-v1.md).
- **Acceptance 4** ("the last Stainless build of a migrated SDK") is re-owned to phase 2 with `stainlex adopt`,
  as D86 decided. Anthropic's package against a derived config is not a migration. The extractor, diff,
  classifier and cases built in M3 are what phase 2 runs against a migrated SDK.
- **Writer change, OM-13 amendment (fix round).** A page response field takes `| null` only when its fragment is
  nullable, or when the scheme does not mark it `required` (the page class stores an absent value as `null` and
  implements the interface). Before this, every response field was written nullable, so a required `has_more`
  read `boolean | null`. A regenerated SDK whose scheme marks a field `required` gets a narrower type.
- **Writer change, integration of tasks 223a and 223c.** A parent resource's namespace leaves a child's
  dual-mode `<Base>Base` out of its re-exports, as the reference's `Beta` namespace does
  (`resources/beta/beta.d.ts`).
- **Inherited by F21 (phase 2):** the error `type` field, the per-endpoint base URL, the typed forms, the runtime's
  own members, the page runtime departures (M1b task 43), the nullable-model alias and `InputSchema#required`
  (OM-13), two namespace omissions and the free-form object. The report's §7 has the rows.

**Status note, 2026-11-10 (M3 task 240, CI run 4; [D72](../06-decisions/decision-log-phase-1-m2.md), D86): the runtime matrix is recorded; `in-progress`, with the open criteria owned by phase 2.** CI run 4 (`42812253607`, commit `bd40f833`, ubuntu, all jobs green) printed the runtime matrix (`gates-lane-h/ci4-runtime-matrix.log`, 120 scenarios per runtime): Node 24.22.2 120/120, Node 22.23.4 120/120, Bun 1.4.4 120/120, Node 18.20.8 112/120, Deno 2.9.8 0/120. None is skipped.
- **Acceptance 1 is met on Node 24, Node 22 and Bun,** which pass all 120. The Bun `uploads/f15-acceptance-5` stall did not recur on Bun 1.4.4; its cause was never found.
- **Node 18 gap, 8 of 120, owner phase 2 (F21).** The 8 failures are `f15-acceptance-1`, `-2`, `-3`, `-4`, `f15-binary-body` and `f15-nested-object` (no global `File`: `File is not defined`, or the runtime's typed error "Uploading files needs the global `File` class, which this runtime does not have. On Node.js, use version 20 or later.") and `f14-websocket-browser-exchange` and `f14-websocket-browser-reconnect` (no global `WebSocket`: no connection is recorded and the close code is 1006). Every other Node 18 scenario passes. The global `File` arrives in Node 20 and the global `WebSocket` in Node 22, and the runtime's own message tells Node 18 users to use Node 20 or later. Phase 2 either adds a fallback for both or raises the declared floor to Node 20 and drops Node 18 from the criterion (the user's call).
- **Deno gap, 120 of 120, owner phase 2 (F21).** Deno fails every scenario before any SDK code runs: the compiled CommonJS driver exits 1 from `Module._resolveFilename` (`node:module`) at `build/conformance/src/driver.js:38:23`, a `require` of a module it cannot resolve. By import order that line is `require("./call-runner")`, but the log keeps only a capped tail of the driver output, so the module name and the reason are UNCONFIRMED. It is a driver or module-resolution gap, not an SDK result.
- **Acceptance 2, 3, 5 and 6 are met:** `f21-acceptance-2`; the six checklist rows and `surface.check-2-diff` (task 223d); `m2-typescript-target`; `client/f21-acceptance-6`.
- **Acceptance 4** is re-owned to phase 2 with `stainlex adopt` (F46), D86.
- **Page status.** Acceptance 1 is not met on two of its four runtimes and acceptance 4 is phase 2, so the page stays `in-progress` and lists both under `open_in_later_phase`, with `options.enable_treeshaking` (accepted, no writer; owned by phase 2, settled by D96) and NDJSON request bodies (D86). The deprecated-parameter form (OD-69) is built: the params type tags a deprecated parameter `@deprecated` (task 115); how Stainless marks it stays UNCONFIRMED.

**Status note, 2026-11-10 (M5c task 499, local run on Windows; [D72](../06-decisions/decision-log-phase-1-m2.md), D96): the runtime matrix after the Deno fix; `in-progress`.** `m2-typescript-target` `f21-acceptance-1` ran 120 scenarios per runtime:

| Runtime | Passed | Failed | Cause |
|---|---|---|---|
| Node 24.22.2 | 120 | 0 | none |
| Node 22.23.4 | 120 | 0 | none |
| Node 20.19.5 | 118 | 2 | `f14-websocket-browser-exchange` and `-reconnect`: Node 20 has no global `WebSocket` (added in Node 22), so no connection is recorded. The global `File` exists, so every upload scenario passes. Expected at the D96 floor |
| Deno 2.9.8 | 119 | 1 | `f14-websocket-browser-reconnect`: one request recorded of two, `closeCode` 0 and `reconnects` 0. Deterministic over three solo reruns; cause not found, UNCONFIRMED |
| Bun | not run | not run | gap: not installed locally; CI run 4 recorded Bun 1.4.4 at 120 of 120 |
| Node 18 | not run | not run | documented gap: no global `File` or `WebSocket`, 8 scenarios (CI run 4: 112 of 120); outside the D96 floor |

- **The Deno failure was never module resolution.** Run solo, a bare `deno driver.js` has no permissions, so the driver's first `require("./call-runner")` is refused with `NotCapable` (read access) from inside `Module._resolveFilename`, which CI's capped output tail showed as a resolution failure. The core driver runner now starts Deno as `deno run` with scoped permissions, computed from the run request (`resolveRuntimeLaunchArguments`): read on the fixture root, write on the run's own folder, net on the scripted server's host and port, and env. The 119 of 120 above was rerun on this scoped set and is unchanged. Node and Bun are unchanged. Specs: `runtime-launch-arguments.constant.spec.ts` and `child-process.driver-runner.spec.ts`.
- **Page status.** Acceptance 1's open part is now the Node 20 `WebSocket` pair (a runtime fact below the Node 22 line), the Deno reconnect scenario, and a Bun confirmation on the Node 20 floor; the entry under `open_in_later_phase` says so.

**Status note, 2026-11-11 (M5c task 495; M4 task 308 verdicts, R4 §6): the four runtime rows are built.** `runtime-typed-forms` (20), `page-runtime-departures` (6), `runtime-own-members` (5) and `per-endpoint-base-url` (3) close, and so does `request-options-own-keys` (1), whose condition no longer holds: the TypeScript parity list falls from 1666 to 1631 rows (0 fix, 1024 config input, 607 phase 2; 1666 is the list after task 493's 40 naming rows left it, from 1706 at task 495's start). Evidence: AN `43686025`, LI `a443d3c3` and OA v7.0.0 `cf810ed5`, all before Castiron; the files are written fresh.
- **Typed forms.** `APIError`'s `TError`, `APIError.generate` and `makeStatusError` take `Object`; `then` and `catch` take `reason: any`; `getAPIList` takes `new (...args: any[]) => PageClass`. The runtime's ESLint block turns off `no-explicit-any` and `no-wrapper-object-types` for these published signatures and nothing else: every `no-unsafe-*` rule stays on, and no `eslint-disable` is written. `makeStatusError`'s call site asserts `Object` for a body that is not JSON (`undefined`), as the reference's `any` hides.
- **Page runtime.** A page class takes its response interface as the body (`core/pagination.ts:148,230,295`), and the `PageConstructor` alias is gone: `requestAPIList` and `PagePromise` spell `new (...args: ConstructorParameters<typeof AbstractPage>) => PageClass`, through a `Pagination` namespace import. The client file imports `Pagination` from `./pagination` with page schemes and from `./core/pagination` without, so either has `AbstractPage`. A typed page class does not fit that constructor type, so a non-GET list now goes through `getAPIList(path, Page, { body, method: 'post', ...options })`, not `requestAPIList(Page, { method, path, ... })`: the call and the entry order are OA `cf810ed5` `resources/vector-stores/vector-stores.ts:113-118`; the place of `method` relative to a method's request defaults (`timeout`, `maxRetries`) is UNCONFIRMED. A top-level array page takes `Array<Item>`: no pinned SDK shows one, UNCONFIRMED.
- **Own members.** `[Symbol.species]` is not written (absent from every SDK; `then`, `catch` and `finally` are overridden, so nothing needs it). `defaultQuery()` returns `Record<string, string | undefined> | undefined`, with a query option sent as `option?.toString()`, as a header option is. `RequestOptions#__security` and `SecurityRequirement` are written only into an SDK that sends the option: per-endpoint security, an OAuth2 client-credentials scheme, or a WebSocket (`isSecuritySelectionWritten`, `ClientBaseTemplateService.fillRequestOptions`), so the Anthropic output has the reference's `RequestOptions`.
- **Per-endpoint base URL.** `RequestOptions#defaultBaseURL` and `buildURL(path, query, defaultBaseURL?)` are written. The call's URL replaces the client's unless the base URL is not the selected environment's: `this.baseURL !== environments[this._options.environment ?? '<first environment>']`, the form LI `a443d3c3` `client.ts:607-609` has for its one `production` environment (the `slot baseUrlOverridden`). A client with no environments is always overridden, and with server variables the environment's URL is unfilled so the base URL never equals it: both UNCONFIRMED, no pinned SDK has them with `defaultBaseURL`. No generated method passes `defaultBaseURL`, and the config trigger (`servers`) stays refused.

**Status note, 2026-11-12 (M5c task 507, M4 task 490 verdict): `options.enable_treeshaking` is built.** The row leaves `open_in_later_phase`. Evidence: the believe-typescript pins `253f2634` (before) and `e335bef3` (after the bot commit "enable tree shaking"), read from the hash-checked reference cache (D97); `src/tree-shakable.ts` is the same 102 lines in cloudflare `ce6485a4`, together `77acf0e5`, beeper `981b2579` and hubspot `4a7b39c0` (admission clause (a), banner and bot authorship). Every citation is `path:line@e335bef`. Off, or `false`, the output is what it was before the option, except one added function: the determinism manifest of all 24 fixtures differs before and after the task in `src/internal/utils/values.ts` alone, which gains `hasOwn` (see Runtime). Before that change the manifest was identical.
- **Resource classes.** `class Characters` becomes `BaseCharacters`, whose first member is `static override readonly _key: readonly ['characters'] = Object.freeze(['characters'] as const);` (`resources/characters.ts:13-15`), then `export class Characters extends BaseCharacters {}` (`:121-124`). Both carry the resource's doc comment. The sub-resource properties move to the subclass (`teams/teams.ts:23-24,143-148`: `Teams extends BaseTeams { logo = new LogoAPI.Logo(this._client) }`), so `BaseTeams` has none. `_key` is the client property path, camel-cased (`['teamMembers']`, `team-members.ts:15`; `['teams', 'logo']`, `teams/logo.ts:15`). The parent assigns the base class after the class (`Teams.BaseLogo = BaseLogo;`, `teams.ts:446`) and re-exports it from its namespace. Stainlex's namespace uses `export import` aliases (OD-56) where the reference uses `export { Logo as Logo, BaseLogo as BaseLogo }`, so the base class is added in stainlex's own form. Each `index.ts` export gains `BaseX` right after `X` (`resources/index.ts`, `teams/index.ts`).
- **Client.** `Base<Client>` and `<Client> extends Base<Client>` already existed (D62, D71). Under the option the statics (`static Acme = this;` and the error classes) leave the base and sit first in the subclass (`client.ts:875-882`), and so do the resource properties already there; `DEFAULT_TIMEOUT` stays on the base. `src/index.ts` already exported `Base<Client>`. The brief and the first plan read this as "the statics move"; the diff shows the properties were already on the subclass, so only the statics move.
- **Runtime.** `core/resource.ts` gains `static readonly _key: readonly string[] = []` only under the option (a block slot, so the file is unchanged otherwise), and a new runtime file `src/tree-shakable.ts` ships only under it (`RuntimeFilesService` decides, as for the WebSocket and OAuth files): `createClient({ resources })` and `Partial<Client>` (`tree-shakable.ts:1-102`). It is written fresh (G20) with the control flow of `tree-shakable.ts:36-48@e335bef` and carries no provenance comment, because the file ships into customer SDKs: the evidence is here. Admission clause (a): the same 102 lines, apart from the client name, are in cloudflare `ce6485a4`, together `77acf0e5`, beeper `981b2579`, hubspot `4a7b39c0` and believe `e335bef3`. The runtime's `internal/utils/values.ts` gains `hasOwn` (`values.ts:32-34@e335bef`; it is in the pre-option believe tree too, `253f2634`, so this adds one function to every SDK's `values.ts` and moves the determinism manifest by that file alone). Departures: `.at(-1)!` is `const [name = ''] = _key.slice(-1)` (the SDK `lib` is ES2020 and the lint forbids `!`), which differs from the source only for a resource class with no `_key`; the constraint `MaybeResource` (a recursive index signature) is `object`, which the repository's lint allows; the doc comment has no `@example`, because a runtime file cannot name the package. The signature uses a `const` type parameter, which needs TypeScript 5.0 (the SDK's devDependency is `^5.7.3`).
- **Tests.** A resource's test file runs twice, against the full client and against `createClient({ resources: [BaseX] })`, the second titled `resource <name> (tree shakable, base)` (`tests/api-resources/characters.test.ts:1-19,146-157`). The imports use the package name with a subpath (`<pkg>/resources/characters`, `<pkg>/tree-shakable`), as stainlex's other generated tests import the client (G47-I3). A sub-resource's test types its client `Partial<Client><{ teams: { logo: BaseLogo } }>`, derived from `createClient`'s `FromDeepEntry` (`tree-shakable.ts:67-80`); no pinned test shows one, UNCONFIRMED. The client's own methods (`top-level.test.ts`) test no resource and are not doubled, UNCONFIRMED.
- **README.** A `### Tree shaking` section comes first under Advanced usage (`README.md:199-275`), in stainlex's own words: `createClient` with the first top-level resource (full class) and the first sub-resource (base class), both read from the SDK model. A call is shown only when the `default` README example calls the first resource; the reference shows a call built from its own method example, which stainlex has no source for. The section is only written for a target whose language profile names base classes (`ILanguageProfile.toBaseClassName`).
- **Corrections to the reference.** [TypeScript target](../03-stainless-reference/targets/typescript.md) said the entry point exports `createClient(...).withResources({...})`; the pinned source has no `withResources`: the call is `createClient({ ...clientOptions, resources: [Characters, BaseLogo] })` (`tree-shakable.ts:29-31`, `README.md:204-211`), and the output is typed from `_key`.
- **Refused.** A resource, or a declared model, whose name is `Base` plus another resource's class name is `Unsupported/NotYetWritten` (kind `clientMemberCollision`, owner F21 (phase 2)), because the resource index and the client namespace would export it twice. The brief named `Name/Collision`, but that code is Stainless's, warning-only and owned by F7 (`stainless-diagnostics.constant.ts:80`), so it cannot refuse a build. What Stainless does is UNCONFIRMED; no source shows it.
- **Not written, UNCONFIRMED.** `tsc-multi.json` gains `"pureClassAssignment": true` in both targets (`tsc-multi.json:6-13@e335bef`, absent at `253f2634`), which makes the build mark `Teams.BaseLogo = BaseLogo` style assignments pure. Stainlex's build is `tsc` plus a post-process script (a spec asserts no `tsc-multi`), so no file reads it, and writing one would be dead output. Without the marks a bundler keeps those assignments, so it drops fewer sub-resources than a Stainless SDK does; the base classes themselves still tree-shake. Owner: phase 3, with the build scripts. `package.json` is unchanged in the reference because its `exports` has `./*`; stainlex enumerates its `exports` from the written paths, so `./tree-shakable` appears with the option and not without.

**Ruling, 2026-11-13 (M5c task 507, fix round 1): `hasOwn` stays in the runtime `values.ts` unconditionally.** Stainless ships it with the option off too (`values.ts:32-34@e335bef`, also in `253f2634`), and the runtime follows the published shape, so no template slot guards it. The TypeScript determinism manifest (`tools/hash-build-output.mjs`, 24 fixtures) was regenerated: against the manifest before the task, `src/internal/utils/values.ts` is the only file that changes, in all 24 fixtures, and a second run is byte-identical. The repository commits no manifest (CI uploads `determinism-<os>.json`), so there is no file to update.

**Dated note, 2026-12-08.** The open criteria above are settled at the phase 2 close by
[D115](../06-decisions/decision-log-phase-2-close.md) (task 499's run is the Node 20 and Deno matrix run; the Deno
reconnect row is phase 3); see the [main page](f21-typescript.md).

**Note, 2027-01-01: why `f14-websocket-browser-reconnect` fails on Deno.** Deno 2.9.8 reports the wrong close code.
- **The fault.** When a connection ends with no close frame, the WebSocket standard gives the `close` event the code 1006. Deno gives
  0. The SDK's class reconnects on 1006 (and 1001, 1005, 1011, 1012, 1013, 1015), not on 0, so it closes for good: one request, `closeCode`
  0, `reconnects` 0, exactly the recorded failure. Deno's tracker has it as [issue 37147](https://github.com/denoland/deno/issues/37147), open
  on 2027-01-01.
- **Proof without stainlex.** A server on `node:net` alone answers the handshake, sends one frame and ends the socket. The client is
  `const ws = new WebSocket(url); ws.onclose = (e) => console.log(e.code);`

  | The connection ends by | Node 24.22.2 | Deno 2.9.8 |
  |---|---|---|
  | the server closing the socket | 1006 | **0** |
  | the server resetting the socket | 1006 | **0** |
  | no server listening | 1006 | **0** |
  | an empty close frame | 1005 | 1005 |

- **Mended in our adapter.** `internal/ws/browser-socket.ts` reads the code 0 as 1006; no socket closes with 0. Without it, on Deno,
  `f14-websocket-browser-exchange` passes and `-reconnect` fails as above, and a dropped connection is never opened again. With it, both
  pass on Deno 2.9.8 and Node 24. The unit test `reports a close event of code 0 … as 1006` (`browser-socket.spec.ts`) fails
  without the line on any runtime.
- **The full Deno row** (Deno 2.9.8, Windows, 2027-01-01, 14 minutes): 142 passed, 0 failed, 16 excepted.
