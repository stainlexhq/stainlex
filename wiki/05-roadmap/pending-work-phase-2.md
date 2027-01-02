---
title: "Pending work: phase 2"
status: living list, written 2026-11-10 (M4 task 329)
---

# Pending work: phase 2

Companion to [pending work](pending-work.md), whose own phase 2 section (§4) stays the list of carried F-page items.
This page holds what the M4 evidence work (task 308) settled: the M5 build rows by lane, the items that wait for new
evidence, and the M4 task ticks. Sources: the dated task 308 notes on the F-pages, the verdict table in the
[M4 design](../07-implementation/phase-2/m4-design-v1.md) §3.4 and §5, the [M5 design](../07-implementation/phase-2/m5-design-v1.md)
and its [appendix](../07-implementation/phase-2/m5-design-appendix-v1.md), the
[M6](../07-implementation/phase-2/m6-design-v1.md) and [M7](../07-implementation/phase-2/m7-design-v1.md) designs, and the
[overnight log](../06-decisions/overnight-decisions-2026-11-10.md) (ON-15 and ON-16 accepted the M6 and M5 designs).
Rows are removed when they land, as on the main page.

## 1. M4 rows

Plan: [M4 evidence plan](../07-implementation/phase-2/m4-evidence-plan-v1.md) and
[tasks 312 to 330](../07-implementation/phase-2/m4-evidence-plan-tasks-2-v1.md).

Done (ticked, 2026-11-10):
- [x] 300 to 316: stale pages, build vs buy, the reference fetcher and fixtures, the Python and Go observed output, the
  F22 and F23 corrections, the carry-over verdicts (308), the provenance standard, stack decisions v3, the openai-python
  read, the ruff WASM spike, toolchains, the check runner and conformance through `IToolchain`, and the
  `ILanguageProfile` port.
- [x] 317: the readme services take `ILanguageProfile` (merged).
- [x] 320: the per-target option models.
- [x] 322: the gofmt check helper.
- [x] 323: the hosted-name guard allow-list.
- [x] 324: the offline Python and Go seeds.
- [x] 329: this page and the spec index note.

Refreshed 2026-11-14 from the lane-h SDD ledgers ("Task N: complete") and the integration log:
- [x] 318: the api-md services and `artefacts.module` (task 318 complete; `4951b275` "refactor(artefacts): no dependency on the TypeScript target").
- [x] 319: `target-build` and `target-check` lose their TypeScript-only branches (task 319 complete; `b245e958` "fix(core): write only the artefacts a target's language profile provides").
- [x] 326: the Go walking skeleton (task 326 complete; `df644201` "feat(target-go): the walking skeleton (v2)").
- [x] 327: the hook and `check:matrix` (task 327 complete; `77419fa9` "chore: the Python and Go checks in pnpm check; check:matrix").
- [x] 328: CI (task 328 complete; `bf3da205` "ci: Python and Go jobs (M4)", tip `466155b5`).

Not ticked:
- [ ] 321: the ruff formatter adapter. Unmatched: no ledger line for task 321.
- [ ] 325: the Python walking skeleton. Unmatched: no ledger line for task 325.
- [ ] 330: the M4 proof (controller). Not complete; the paid CI run needs the user (see "Blocked on the user").

## 2. M5 build rows, by lane

Task numbers are from the M5 appendix. M5a is tasks 400 to 439, M5b 440 to 489 and M5c 490 to 529. M5c rows 507 to 516
are the reserved pool for what task 490 admits.

### M5a, Python (F22)

- [x] F15 NDJSON request bodies: raw bytes, with no content type set. A stainlex choice there is UNCONFIRMED (task 413,
  written; an optional NDJSON body stays refused).
- [x] F15 multipart `encoding.<part>.contentType`: an `application/json` part is sent as one JSON part (task 413 complete, `a7785461`
  "feat(target-python): uploads and request bodies"; CF-PY
  `scripts.py:268,629`; task 413). Evidence: CF-PY `workers/scripts/scripts.py` `update` at `f9186cff` sends one
  JSON part through `make_request_options(..., multipart_syntax="json")` (R5 section 2c). The SDK model now carries the
  parts (`IMethodModel.jsonEncodedParts`), and the Python writer refuses such a method as
  `Unsupported/NotYetWritten` for now; writing it needs `multipart_syntax` in the runtime's request options.
- [ ] F19 default query `style` and `explode`: Python's base default is repeat with brackets in all four SDKs read
  (CF-PY `_qs.py:26-27`), which contradicts the docs and is UNCONFIRMED. Settled per language in the Python writer:
  task 405 (the `_qs` runtime, all four array formats), task 411 (the `_client` default, where the `qs` default is set)
  and task 432 (the F22 wiki corrections). Task 405 is complete; 411 is not; 432 is unmatched (no ledger line).
- [x] 434: Python paginated methods and schemes (ON-65; task 434 complete, `1b75349f` "feat(target-python): paginated methods").
  Five schemes stay refused and re-owned on F22.
- [x] 435: Python client-core shapes (ON-65; task 435 complete, `b694071a` "feat(target-python): client options, server
  variables and request defaults"). Server variables and option default values stay refused for want of pinned Python
  evidence.
- [ ] 436: Python non-model responses, header params and `x-stainless-const` (ON-65; ledger: dispatched, not complete).
- [ ] 437: Python JSON Lines and switch-less streams (ON-65; ledger: not complete).
- [x] 438: Python form bodies and a shared auth header (ON-65; `7f567eaf` "feat(target-python): form bodies and a shared auth
  header" and `8f34251b`, first-wins as in openai-python). Form bodies stay refused; listed for 425.
- [x] 439: the OA citation sweep (ON-66; task 439 complete, `ed0206a0` "fix(target-python): cite the Stainless-generated
  openai-python, not the Castiron build"). openai-python v2.53.0 `@5e36cd3` is the pin.
- [x] 425 prep, `runVariant` on `ITargetException` (the 424 ruling). `b0aec6f1` "feat(conformance): a target exception can name
  one run variant" and `e90b418f` (wiki) are on the integration branch.
- [ ] Gate 425 may split a shared fixture along shape lines (dated rule from 434/435, `ba9659da`). The split decides which
  scenarios are listed.
- [ ] Gate 425 `notWritten` rows for the shape-refused scenarios (ON-65 raises the `notWritten <= 15` bound by exactly the
  listed rows). 435: about 30 scenarios in client-core and client-quiet, count per fixture at 425. 434: 5 schemes refused,
  scenario count at 425. 436: scalar list responses, count at 425. 437: switch-less SSE, count at 425. 438: form
  bodies, count at 425.

### M5b, Go (F23)

- [ ] F15 multipart `encoding.<part>.contentType`: Go sends an `application/json` part as one JSON part (CF-GO
  `internal/apiform/encoder.go:32-35,178-230`; v2 multipart, task 449). Unmatched: no ledger line for task 449.
- [ ] F19 default query `style` and `explode`: the v1 enum zero value is comma (LI-GO and OA-GO
  `internal/apiquery/query.go`). Settled in the Go writer: task 453 (the v1 `apiquery` runtime) and task 457 (query settings per struct, comma and
  brackets by default). Task 453 is complete (`339b595e` "feat(target-go): the v1 runtime"); 457 is unmatched (no ledger line).

### M5c, TypeScript carry-over

- [x] F7 `paginated-response-naming` (39 rows): the page alias is the item name pluralised plus the page class; an
  inferred item is `<Method>Response`. Evidence in four SDKs (task 493). Built (task 493).
- [x] F7 per-resource method-name scope (388 rows): names are scoped per resource, and a numbered fallback appears only
  between siblings of one parent. This contradicts the SDK-wide name set of D38. Own mini-design (task 491) that amends
  D38, then the build (task 492), gated on the Cloudflare benchmark and the parity re-baseline. Built (tasks 491, 492).
- [x] F21 `runtime-typed-forms` (20), `page-runtime-departures` (6), `runtime-own-members` (5) and
  `per-endpoint-base-url` (3): bannered Anthropic, Lithic and OpenAI v7.0.0 evidence (task 495; F18 `.asResponse()` and
  `_thenUnwrap` follow in 496). `[Symbol.species]` is absent from every SDK and `__security` belongs to per-endpoint
  security. The per-endpoint trigger (config `servers`) is unobserved. Built 2026-11-11 (task 495, F21 status note).
- [x] F18 `.asResponse()` and `_thenUnwrap` in `core/api-promise.ts`: built with the F21 runtime rows (task 495) and
  confirmed against the pinned reference, with the runtime unit tests added in task 496 (`typescript-output-observed.md`
  row 7). Built 2026-11-12 (task 496, F18 status note).
- [x] F15 NDJSON request bodies for TypeScript (raw body, `application/x-ndjson`) and `paginatedMultipartBody` (the
  runtime `getAPIList` takes a promise of options; whether Stainless emits such a method stays UNCONFIRMED) (task 497). NDJSON built; the writer still refuses `paginatedMultipartBody`, and its runtime half is pinned by tests ([M5c proof](../07-implementation/phase-2/m5c-proof-v1.md)).
- [x] F8 `x-stainless-param` string form (CF R2 `storage_class` sent as header `cf-r2-storage-class`) (task 498). Built (task 498).
- [x] Evidence triage for the rows without a pinned source yet (task 490), then build rows from the pool 507 to 516. Done: 507 to 509 built, 510 to 516 lapsed.

## 2b. Blocked on the user

- `pnpm seed:python`, including a hash-pinned `standardwebhooks` line.
- `pnpm seed:go`.
- ON-36 new dependencies: release-please and verdaccio (tasks 552 to 554 and dependents); esbuild@0.28.2 for
  `apps/action` (task 585, and 586 to 592).
- The paid CI run (task 330).

## 3. Phase 3, re-check on new evidence

Owner "phase 3, re-check on new evidence" (D103 item 4). Each item keeps its diagnostic or refusal. They are re-checked
at the start of phase 3, together with build vs buy.

- [ ] F7 `batch-params-type-reuse` (100 rows): one instance, and the same SDK writes it inline in beta.
- [ ] F7 `X`/`XParam` (40 rows): Anthropic and Cloudflare contradict each other. Do not build "both-sided means Param".
- [ ] F7 `param_model` and `force_params_generation`: no source.
- [x] F21 `nullable-model-alias` (3): four pins agree, fixed in M7 parity round 5 (2026-12-06; F21 note).
- [x] F21 `resource-namespace-omits-model` (2): observed with no rule; accepted as a difference (D272, 2027-01-01).
- [ ] F8 `x-stainless-param: false`: no source.
- [x] F11 `duplicateAuthHeader` (an addition to design §5, from task 308's provenance result): the openai-node file read (b7fe31a0) is a Castiron file, so the provenance check failed.
  A lead only: v7.0.0 (cf810ed5) carries the Stainless banner and `options.__security ?? { bearerAuth: true }`. M5c task
  490 re-reads it under the full rule. **Done 2026-11-13 (M5c task 508):** lifted under per-endpoint security on the
  Finch, keycard, chunkify and grid evidence ([F11](../02-spec/f11-authentication.md), task 508 note).
- [ ] F11 an `http` scheme's `Authorization` as a client-managed header: partial, omit-by-null and override-by-header only.
- [ ] F11 `disable_base64` on a non-basic scheme: schema only, no basic-auth SDK found.
- [ ] F13 `continue_on_empty_items` with no stop field: the refusal is correct and stays.
- [ ] F14 `webSocketPathParameter`: the only example is a Castiron file.
- [ ] F14 the WebSocket upgrade 401 replay: no source. No replay is shipped.
- [ ] F14 the four `streamingMethodShape` refusals: no source.
- [ ] F15 a file inside a declared model: no source. The refusal stays.
- [ ] F15 Go NDJSON request bodies: Go sends multipart, which is UNCONFIRMED as intended.
- [ ] `readme.example_types`: no source.
- [ ] Deviation from the M4 design §5 list: these are re-owned in the [M5 design](../07-implementation/phase-2/m5-design-v1.md) §5, not M4's. Python
  `use_eager_iterables`, the idempotency-header configuration shape, offset and page-number page names beyond the
  configured-scheme rule, and Python webhooks and WebSockets unless task 400 finds them; Go WebSockets, webhooks,
  environments beyond `WithEnvironment<Name>`, v1 SSE streaming, `code_style: v2_migration`, the six `NotYetHonoured`
  options, path-parameter escaping and the digit-leading enum rule.

**`open_in_later_phase` entries (task 650).** Each row below is an entry with `owner: phase 3` on its F-page:
- [F7](../02-spec/f07-models-and-naming.md): `batch-params-type-reuse`; `X`/`XParam`; `param_model` and `force_params_generation`.
- [F8](../02-spec/f08-openapi-extensions.md): `x-stainless-param: false`.
- [F11](../02-spec/f11-authentication.md): an `http` scheme's `Authorization` as a client-managed header; `disable_base64` on a non-basic scheme.
- [F13](../02-spec/f13-pagination.md): `continue_on_empty_items` with no stop field.
- [F14](../02-spec/f14-streaming-and-websockets.md): `webSocketPathParameter`; the upgrade 401 replay; the four `streamingMethodShape` refusals.
- [F15](../02-spec/f15-file-uploads.md): a file inside a declared model; Go NDJSON request bodies.
- [F19](../02-spec/f19-serialisation-and-presence.md): path, header and cookie parameters and the `+json` request media type (task 490).
- [F21](../02-spec/f21-typescript.md): `nullable-model-alias`; `resource-namespace-omits-model`; acceptance 4 (D108, no adopted tier A TypeScript fixture). *2027-01-02: all three are settled (D272, D276).*
- [F22](../02-spec/f22-python.md): the M5a unsourced items and the lumaai-python check 2 rows (D109).
- [F23](../02-spec/f23-go.md): the M5b refusals, the four `NotYetHonoured` options (460-K) and hypeman's wire equality (D108).
- [F34](../02-spec/f34-readme-and-repo-scaffolding.md): `readme.example_types`.
- [F37](../02-spec/f37-custom-code-preservation.md): acceptance 4, a resolution on a config branch not reopened (ON-59).
- [F46](../02-spec/f46-stainless-migration.md): D107 fixtures (isaacus, honcho, grid) and D108 hypeman wire equality.
- *Updated 2026-12-08:* D111, D112 and D113 are entered (in the [phase 2 decision log](../06-decisions/decision-log-phase-2.md)), and the close rulings D114–D127 are in [decision log — phase 2, close](../06-decisions/decision-log-phase-2-close.md); M4 is D121 and the 1021 config-input rows D122. Any re-owning of the stlc snapshot meaning on F46 (task 600) is not yet entered.

Moved to [F37](../02-spec/f37-custom-code-preservation.md) as `adopt` fixtures, not generator output:
`nested-deprecated-model-alias`, `error-type-field` and `InputSchema#required`.

## 4. Later milestones

- **M6** ([design](../07-implementation/phase-2/m6-design-v1.md), tasks 530 to 599): M6a, surface and breaking changes
  (F41); M6b, the repo workflow (F37 to F40). GitLab repos, the non-npm publishers and the 60-day pause are re-owned
  there.
- **Executable files on the generated branch (owner F37, M6b).** The generated-branch service must stage files
  marked `isExecutable` with `git update-index --chmod=+x`, so the bit survives on Windows (`core.fileMode` false). It
  needs the flagged paths passed down from the writer. Origin: task 420 follow-up, [F22 scripts](../02-spec/f22-python-scripts.md).
- **M7** ([design](../07-implementation/phase-2/m7-design-v1.md), tasks 600 to 660): F9 `init`, `migrate`, `adopt`, the
  parity proof and the publishing handover. Its five re-owned items are in the M7 appendix §E.

## 5. After M6 (2026-11-28, task 598)

M6 (tasks 530 to 599) is built to task 598; the close is task 599. What it leaves, with owners:

- **The `stainlex init` fallback (task 585, M7).** `guess_config` with no assist plugin raises `Action/GuessConfigWithoutAssist` and builds from the existing config. Wiring `init`'s bootstrap in follows when `init` leaves its later-phase stubs.
- **Python and Go rows, split 2026-12-05 (controller ruling; task 520-P).** Python is `releaseState` shipped: `stainlex build` and the action write it. Done for Python: F39 acceptance 2 and 5 run against a real Python build, the success criterion 7 Python case runs (pyright from the seeded `.cache`), and F41's Python writer cases run. Still open for Python: F37 to F40 acceptance on Python histories (every scenario runs TypeScript; none is written for Python yet; owner: a follow-up task after 520-P) and `init` (next item). Go stays `preview` until the Go lane proof (task 472): its success criterion 7 and F41 cases keep their `skipIf`, and the Go half of 520 and the M5 close wait for 472. **Update 2026-12-06 (task 520-G):** Go is shipped too: `stainlex build` and the action write it, its success criterion 7 and F41 writer cases run, and `init` still writes TypeScript only (F9 note of this date). Still open for Go: F37 to F40 acceptance on Go histories (owner: a follow-up task after 520-G) and the full Go leg of task 644 ([M5 proof](../07-implementation/phase-2/m5-proof-v1.md)).
- **`init` writes TypeScript only (ruled 2026-12-05, 520-P; follow-up `520-P-init`, owner F22 and F9).** Python is shipped, but `init` enables only the targets on the allow-list `initTargets` (`packages/core/src/constants/init-targets.constant.ts`), not every shipped writer, so F9 acceptance 1 holds. Python on the Petstore gives 13 `Unsupported/NotYetWritten` Errors (a non-string positional path parameter, a camelCase parameter name, a `$shared` params twin, a non-model response, a parameter-name clash). `520-P-init`: the Python writer handles those shapes, then `init` adds Python with a snake_case `package_name` guessed from the title (stainlex's own F9 heuristic, UNCONFIRMED against Stainless). **Update 2026-12-05 (`520-P-init`):** the camelCase body field and the map-of-scalars response are written (UNCONFIRMED compositions); 12 Errors remain from shapes no pin shows (integer positional path parameter, `$shared` params twin, alias on a formatted value, path parameter named like a body field), owner F22, so `init` stays TypeScript only.
- **`adopt` and task 641 (2026-12-05, 520-P).** With Python shipped, `adopt` writes T1 for a repo whose name a Python target's `production_repo` names. A repo whose name no built target's `production_repo` names gets no T1 ("the build wrote python, typescript, and the rule picks none"), where a lone TypeScript target used to be picked. `cli-program.adopt.spec.ts` names its scripted clones as `production_repo` does.
- **569-W.** Built for the CLI: `build --integrate --config-branch <B>` reaches `ConfigBranchService`, and config-branch picks are vetted as the integrated branch's are (F37 note of 2026-11-28). Still open: no action mode passes a config branch (F40), and the merge into the parent (`mergeIntoParent`) is unvetted and called by no command (F37). Owner: F37. **Update 2026-12-06 (M7 closing task C-branch-merge):** both closed. The action's `build` mode maps `branch` to `--config-branch`, and its `merge` mode merges `merge_branch` into each integrated branch through `mergeIntoParent`, vetted before the branch moves (F37 and F40 notes of 2026-12-06). Left: a config-branch build pushes nothing, so `merge` on another runner needs the config branch's branches pushed by hand.
- **597-Q (closed 2026-12-05).** release-please's implicit per-`release-type` version files are pinned (`strategies/python.ts`, `node.ts` and their updaters at `ea20bc26`) and bumped by F38's release PR; see the [F38 note](../02-spec/f38-versioning-and-release.md) and [release-please implicit version files](../03-stainless-reference/release-please-implicit-version-files-v1.md).
- **597-R (closed 2026-12-05).** The action's release mode reads every `version.py` of `next`'s tip for the release PR, through a recursive file listing added to the `repo` package; see the [F38 note](../02-spec/f38-versioning-and-release.md).
- **597-S (closed 2026-12-05).** `AdoptionReleasePathService` (`packages/migrate`) now bumps the release-please implicit files through `ImplicitVersionFilesService`, the one implementation the release PR uses; see the [F38 note](../02-spec/f38-versioning-and-release.md).
- **Task 596's logged items, for the next action-template task.** Two toolchain install paths (the action's own `npm ci` and the generated workflows' fast path, M8); the comment wording at `release-action.yml:21`; the temporary-directory race the install paths share.
- **F37 acceptance 4 and rerere replay.** Phase 3 (ON-59).
- **Section 2b is resolved for M6.** The ON-36 dependencies (web-tree-sitter and grammars, release-please, verdaccio, esbuild@0.28.2) were approved on 2026-11-14 (ON-68). release-please and verdaccio then failed the `trustPolicy` install and were dropped; see [stack decisions v4](../07-implementation/stack-decisions-v4.md).

## Related

- [Pending work](pending-work.md) and [M2b close: pending work](pending-work-m2b-close.md).
- [M4 design](../07-implementation/phase-2/m4-design-v1.md) and [M5 design](../07-implementation/phase-2/m5-design-v1.md).

**Dated note, 2026-12-25 (D168).** The phase renumber (phase 3 is F30, F31, F36, F45, F47–F49; phase 4 is F43 and F44; phase 5 is F24–F28 and F32; phase 6 is F29 and F33) moves every row here that names `phase 3` as an owner to `phase 4`, except the Deno reconnect row of F21 (D115), which stays phase 3. The rows are not rewritten; each F-page's `open_in_later_phase` list and dated note is the current record.

**Dated note, 2026-12-25 (D129, D168).** The task 490 rows owned by "phase 3, re-check on new evidence" are owned by `phase 4` (the owner text in the Go and Python writers and the conformance scenarios says so). Bun's owner, proposed at the phase 2 close with no ruling, is `phase 4`. Every F-page carries one dated note per carry-over item of D129's table.
