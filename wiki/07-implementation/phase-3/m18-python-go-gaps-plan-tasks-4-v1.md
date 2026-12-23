---
title: M18 Python and Go gaps plan, tasks 4 (v1) — pagination completeness
version: 1
status: draft 2026-12-23 (task 1380), awaiting the maintainer's rulings PG-1 to PG-9 below
milestone: M18
---

# M18 Python and Go gaps plan, tasks 4 — pagination completeness

The maintainer ruled on 2026-12-23 that every pagination kind stainlex's config accepts (`cursor`, `cursor_id`,
`cursor_url`, `offset`, `page_number`, `fake_page`, and the options [F13](../../02-spec/f13-pagination.md) defines)
is written by the Python and Go writers by the end of M18, Go on both the v1 and the v2 surface. These tasks
(1381–1399) do that. The [M18 plan](m18-python-go-gaps-plan-v1.md)'s global constraints and review focus apply,
including the evidence rule: a form is written from a pinned Stainless SDK, or written by analogy and marked
UNCONFIRMED in code, on its F-page and in the support matrix. The evidence is
[reference SDKs v4](../../03-stainless-reference/reference-sdks-v4.md) (task 1380; "v4 §2.1" below is its Python
table, §2.2 Go v2, §2.3 Go v1). Pin keys (SP, SG, MP, MG, TP, TG, LP, ZP, RG, XG, SL, FG, DG, OG, CP, CG, GP, GG, L,
K) are v4's.

Go paths are under `packages/targets/go/src`, Python paths under `packages/targets/python/src`. Every Go task covers
v1 and v2 (H-13 (a)) and runs gofmt and `go vet` on its goldens. A runtime page is written fresh in the target's
existing page-file service, never copied from a pin.

## 1. Inventory on `feat/m18-python-go-gaps` (2026-12-23)

Read from `python/src/services/pagination-scheme.service.ts`, `go/src/services/pagination-scheme.service.ts`,
`go/src/services/v1-pagination-scheme.service.ts`, `go/src/constants/go-offset-page.constant.ts`, the refusal
registries (`python-client-refusal-rows.constant.ts` `pagination*`, `go-method-refusal-rows.constant.ts`
`paginationScheme`, `v1PaginationScheme`) and the 14 `f13-*` scenarios over the fixtures `pagination`,
`pagination-cursor`, `pagination-offset` and `pagination-single`. TypeScript writes every row (its
`page-navigation.service.ts`). "In flight" rows are not planned here.

| Kind / option | Python | Go v2 | Go v1 |
|---|---|---|---|
| `cursor`, top-level next cursor field | written (A), `has_next_page` optional | written only with `has_next_page` (A) | written only without `has_next_page` (K) |
| `cursor`, previous cursor | written (A) | written (A `Page`) | refused |
| `cursor_id`, forward | written (L) | refused (`kind cursor_id is not written`) | written (L) |
| `cursor_id`, backward (`previous_cursor_id_param`) | written (L) | refused | refused |
| `cursor_url` (field or `Link` header) | refused (`paginationKind`) | refused | refused |
| `offset` with a total | **in flight: task 1326** (lane m18-lane-1324) | written (1336) | written (1336, UNCONFIRMED) |
| `offset` without a total, with a start field, or a nested total | refused (1326 refuses them) | refused | refused |
| `page_number` with current page and total fields | written (H) | refused | refused |
| `page_number` with neither, or only one | refused (`paginationTotalPageCount`, `paginationCursor`) | refused | refused |
| `fake_page` (object) | written (L) | refused | refused |
| `is_top_level_array` | refused (`paginationField`) | refused | refused |
| `from_header` | refused (`paginationField`) | refused | refused |
| a nested field (`path` > 1) | refused (`paginationField`) | refused | written only as K's holder-only next cursor |
| `param_location: body` | written for a forward cursor (UNCONFIRMED); previous refused (`paginationPreviousCursorInBody`) | refused | refused |
| `continue_on_empty_items` | refused (`paginationContinueOnEmpty`) | refused | refused |
| `description` | refused (`paginationDescription`) | accepted, not written | accepted, not written |
| `max_per_page` | request only; response refused | request only | request only |

Conformance today: Go v2 passes `f13-offset`; v1 passes `f13-offset` and `f13-acceptance-5`; Python passes none
through the runner (`notWritten`, owner F22) except by pytest. Every other `f13-*` scenario is `notWritten` for
Python and both Go surfaces, mostly because its fixture holds a refused scheme beside its own.

## 2. Task index (tasks 4)

| Task | Lane | Size | What | Depends on |
|---|---|---|---|---|
| 1381 | seam | M | one single-scheme conformance fixture per kind and option; scenarios moved; U-rows | 1336 |
| 1382 | python | M | page writer split per kind (no behaviour change) | 1381, 1326 |
| 1383 | python | M | `cursor_url` | 1382 |
| 1384 | python | M | `page_number` without its page fields | 1383 |
| 1385 | python | M | `offset` without a total, with a start field | 1384 |
| 1386 | python | M | top-level-array responses and header fields | 1385 |
| 1387 | python | M | nested fields | 1386 |
| 1388 | python | S | `continue_on_empty_items`, `description`, `max_per_page`, body cursors | 1387 |
| 1389 | go | M | one page resolution for both surfaces, per kind (no behaviour change) | 1381 |
| 1390 | go | M | `cursor`: v2 without `has_next_page`, v1 with it, previous cursors | 1389 |
| 1391 | go | M | `cursor_id` on v2, backward schemes on both | 1390 |
| 1392 | go | M | `cursor_url` | 1391 |
| 1393 | go | M | `page_number` | 1392 |
| 1394 | go | S | `fake_page` | 1393 |
| 1395 | go | M | `offset` without a total, with a start field | 1394 |
| 1396 | go | M | top-level-array responses and header fields | 1395 |
| 1397 | go | L | nested fields | 1396 |
| 1398 | go | M | body cursors and `continue_on_empty_items` | 1397 |
| 1399 | close | S | F13 status, acceptance 1–5 in every target, matrix check | 1388, 1398 |

**Order.** 1381 first, alone (it moves scenario files both lanes edit). Then two lanes, each strictly serial because
every task edits the same scheme and page-file services: python (1382 → 1388, 1382 after 1326 merges) and go
(1389 → 1398). 1399 last, then 1370 (support matrix) regenerates. **Estimate** (S 0.5 h, M 1 h, L 1.75 h, each with
review and a fix round): 3 S, 15 M, 1 L ≈ 18.25 agent hours of task work; longest chain 1381 → go lane → 1399 ≈
11.75 h, plus the 25% buffer: **about 12–15 agent hours wall clock** with the two lanes in parallel.

**Waits on (every task).** The rulings PG-1 to PG-9 (§4). A task names the ones that change its brief.

---

## 3. The tasks

### Task 1381: one conformance fixture per kind and option (M)
- **Files.** `packages/conformance/fixtures/`: new single-scheme fixtures `pagination-cursor-url` (`link_page` with
  a `cursor_url_field` in the body, and a second fixture `pagination-cursor-url-header` with `from_header: Link`),
  `pagination-page-number` (`numbered_page`), `pagination-fake-page` (an object `single_page`, and
  `pagination-fake-page-array` with `is_top_level_array`), `pagination-cursor-id` (`cursor_id_page` with
  `ending_before`), `pagination-body-cursor` (`search_page`), `pagination-continue-on-empty` (`continuing_page`),
  each with only its own resource, as task 1336 did for `pagination-offset`. Move each `f13-*` scenario to the
  fixture of its own scheme (`f13-acceptance-3`, `f13-cursor-url-query-authoritative` → cursor-url-header and
  cursor-url; `f13-page-number`; `f13-fake-page` → fake-page-array; `f13-acceptance-4-b` → continue-on-empty;
  `f13-body-location`; `f13-backward`, `f13-acceptance-1`, `f13-auto-equals-manual`, `f13-page-error-retried` →
  cursor-id); add `f13-fake-page-object`, `f13-page-number-no-fields` (GP form: stop on an empty page),
  `f13-offset-no-total`, `f13-cursor-header` (TP form: `X-After-Cursor`) and `f13-nested-cursor` (CP form:
  `result_info.cursor`, on a new `pagination-nested` fixture) scenarios. Each scenario's
  `targetExceptions` is rewritten to name only its own scheme's refusal (the reason today names the whole fixture).
  Add U-21 onward to the [design appendix](m18-python-go-gaps-design-appendix-v1.md) §B for each UNCONFIRMED row of
  v4 §2, each owned by the task below that writes it.
- **Tests.** TypeScript passes every moved and new scenario unchanged (`test/e2e/m2a-conformance.e2e.spec.ts`
  counts updated); the Python and Go conformance e2e counts updated so no scenario changes outcome yet;
  `it('gives every f13 scenario a fixture holding only its own scheme')`.
- **Commit:** `test(conformance): one pagination fixture per kind and option (F13)`. **Depends on:** 1336.

### Task 1382: Python page writer split per kind (M)
- **Files.** `services/pagination-scheme.service.ts` (`writtenKinds`, `requireWrittenPurposes`) and
  `services/pagination-file.service.ts` (346 lines, at the 300 counted-line cap): one next-page writer per kind
  behind one interface (`interfaces/i-python-page-kind-writer.ts`), chosen by `PaginationKind`, so 1383–1388 each
  add or widen one file. Behaviour-neutral.
- **Tests.** Every Python pagination golden and `pagination-file.service.spec` unchanged; lint and typecheck.
- **Commit:** `refactor(python): one page writer per pagination kind (F22)`. **Depends on:** 1381, 1326 merged.

### Task 1383: Python `cursor_url` (M)
- **Files.** A `cursor_url` writer: SP's page (v4 §2.1: `next: Optional[str] = None`, `None` when the URL is `None`,
  else `PageInfo(url=httpx.URL(url))`); `writtenKinds` gains `cursor_url` with `items`, `cursor_url_field` and
  `has_next_page`. A `Link` header (`from_header: Link`) per PG-1: by the recommended option, the `rel="next"` target
  read in `build` (1386's seam) and marked UNCONFIRMED in code, F13, F22 and the matrix. The `paginationKind` row's
  comment no longer names `cursor_url`.
- **Tests.** `it('writes a cursor_url page that follows the next URL')`; goldens against SP
  `pagination.py:15-52`; conformance `f13-cursor-url-query-authoritative` passes, `f13-acceptance-3` passes per PG-1;
  pytest walk of three pages and a stop on a missing URL.
- **Commit:** `feat(python): cursor_url pagination (F22, F13)`. **Depends on:** 1382. **Waits on:** PG-1.

### Task 1384: Python `page_number` without its page fields (M)
- **Files.** The `page_number` writer: no current page or total field → GP/CP's request page plus one, stopping on
  an empty page (v4 §2.1); a current page field with or without a total → LP's form (`current_page` `1` when `None`,
  stop when the total is present and reached), replacing H's form where they differ only by the optional total;
  the request page with a total and no current page field → composed (GP request read, LP stop), UNCONFIRMED.
  Remove the `paginationTotalPageCount` row and the `page_number` case of `paginationCursor`.
- **Tests.** Goldens for the three forms against GP `:315-329`, LP `:212-234`; `f13-page-number` and
  `f13-page-number-no-fields` pass; H's golden unchanged or its change named.
- **Commit:** `feat(python): page_number pagination without page fields (F22, F13)`. **Depends on:** 1383.
  **Waits on:** PG-7.

### Task 1385: Python `offset` without a total, with a start field (M)
- **Files.** The `offset` writer from 1326: no `offset_total_count_field` → GP `OffsetPageCDN` (`:435-463`: next
  offset sent until an empty page); `offset_count_start_field` → LP (`:26-55`: `offset = self.offset`, none → no next
  page). F13's I1 (`continue_on_empty_items` with no stop field) stays refused.
- **Tests.** Goldens against GP and LP; `f13-offset-no-total` passes; a pytest walk stopping on an empty page.
- **Commit:** `feat(python): offset pagination without a total (F22, F13)`. **Depends on:** 1384, 1326.

### Task 1386: Python top-level-array responses and header fields (M)
- **Files.** The page class gains GP/TP's `build` classmethod when any field is `is_top_level_array` or
  `from_header` (v4 §2.1: `cls.construct(None, **{**(data if is_mapping(data) else {"<items>": data}), "<field>":
  response.headers.get("<Header>")})`, an integer through `maybe_coerce_integer`, a boolean through
  `maybe_coerce_boolean` (UNCONFIRMED for a boolean: TP has none)); remove those two causes from `paginationField`.
  A runtime helper the pins import (`maybe_coerce_integer`) is checked present in the Python runtime, else written
  fresh.
- **Tests.** Goldens against GP `:400-406` and TP `:19-52`; `f13-fake-page` (array) and `f13-cursor-header` pass.
- **Commit:** `feat(python): top-level-array and header pagination fields (F22, F13)`. **Depends on:** 1385.

### Task 1387: Python nested fields (M)
- **Files.** A nested items, cursor, total or page field: one helper model per holder named `<Page><Holder>`
  (`OffsetPageCDNLogsMeta`, `CursorPaginationResultInfo`; a holder of the items is generic,
  `V4PagePaginationResult(GenericModel, Generic[_T])`), the page field `Optional[<Holder>] = None`, and the read
  through nested `is not None` checks (v4 §2.1, CP `:41-69, 135-163`, GP `:497-531`); the helpers are exported in
  `__all__` as CP does. Remove the nested cause from `paginationField`; a name clash with a declared model is
  `Model/GeneratedNameClash`.
- **Tests.** Goldens against CP and GP; `f13-nested-cursor` passes.
- **Commit:** `feat(python): nested pagination fields (F22, F13)`. **Depends on:** 1386.

### Task 1388: Python `continue_on_empty_items`, `description`, `max_per_page`, body cursors (S)
- **Files.** `continue_on_empty_items` → MP/TP's `has_next_page` override returning `self.next_page_info() is not
  None` (form seen, its key UNCONFIRMED, PG-3); `description` per PG-5; a `max_per_page` response field per PG-6;
  a previous cursor in the body per PG-4's Python half (recommended: written by analogy as `PageInfo(json=…)`,
  UNCONFIRMED). Re-cite the forward body cursor from UNCONFIRMED to seen (MP `:97`, LP `:319`, ZP `:39`). Remove the
  rows `paginationContinueOnEmpty`, `paginationDescription`, `paginationPreviousCursorInBody` as each is written.
- **Tests.** Goldens; `f13-acceptance-4-b` and `f13-body-location` pass for Python.
- **Commit:** `feat(python): the remaining pagination options (F22, F13)`. **Depends on:** 1387. **Waits on:** PG-3,
  PG-4, PG-5, PG-6.

### Task 1389: Go page resolution for both surfaces, per kind (M)
- **Files.** `services/pagination-scheme.service.ts` (376 lines) and `v1-pagination-scheme.service.ts` (422) both
  exceed the 300 counted-line cap once more kinds land: move each kind's checks and next-page lines into one
  per-kind module shared by the two surfaces (as `constants/go-offset-page.constant.ts` already is for offset), with
  the surface choosing only the page shape (L's v1 `xxxJSON` struct, A's v2 `respjson` struct). Behaviour-neutral.
- **Tests.** Every Go pagination golden, `pagination-file.service.spec`, `v1-pagination-file.service.spec`,
  go parity and the offset process spec unchanged.
- **Commit:** `refactor(go): one page resolution per pagination kind for both surfaces (F23)`. **Depends on:** 1381.

### Task 1390: Go `cursor` (M)
- **Files.** v2: a cursor page with no `has_next_page` (GG `CursorPageWaap`, `:24-77`; MG `:21-52`); v1: with
  `has_next_page`, L's v1 check before K's next-cursor lines (composed, v4 §2.3); a previous cursor field on v1
  declared and never sent (SL `:1123-1162`), and on v2 kept as A writes it. Remove the matching `v1PaginationScheme`
  causes.
- **Tests.** Goldens on both surfaces; `f13-acceptance-2`, `f13-acceptance-4-a` pass on v1 and v2.
- **Commit:** `feat(go): cursor pagination in every form on both surfaces (F23, F13)`. **Depends on:** 1389.
  **Waits on:** PG-7.

### Task 1391: Go `cursor_id` on v2, backward schemes on both (M)
- **Files.** v2: OG's `CursorPage` (`:119-157`: `HasMore` checked with `JSON.HasMore.Valid()`, the last item's
  field by `reflect` `FieldByName("<Field>")`, sent `option.WithQuery`); a scheme with `previous_cursor_id_param` or
  `previous_cursor_param` writes the forward page on both surfaces and leaves the previous parameter a plain method
  parameter (PG-2); `f13-backward` becomes a recorded Go divergence. OG's admission per PG-8.
- **Tests.** Goldens on both surfaces; `f13-acceptance-1`, `-5`, `f13-auto-equals-manual`, `f13-page-error-retried`
  pass on v1 and v2.
- **Commit:** `feat(go): cursor_id pagination on v2, and forward paging of backward schemes (F23, F13)`. **Depends
  on:** 1390. **Waits on:** PG-2, PG-8.

### Task 1392: Go `cursor_url` (M)
- **Files.** v2: SG's `CursorURLPage` (`:22-75`: `url.Parse` of the field, each query pair applied with
  `option.WithQuery` on a clone, the path kept); v1: the same lines in L's v1 shape, UNCONFIRMED (PG-7); a `Link`
  header per PG-1 (recommended: `r.res.Header.Get("Link")`, its `rel="next"` target, UNCONFIRMED on both surfaces).
- **Tests.** Goldens on both surfaces; `f13-cursor-url-query-authoritative` and, per PG-1, `f13-acceptance-3` pass on
  v1 and v2.
- **Commit:** `feat(go): cursor_url pagination on both surfaces (F23, F13)`. **Depends on:** 1391. **Waits on:**
  PG-1, PG-7.

### Task 1393: Go `page_number` (M)
- **Files.** No page fields: GG (`:560-604`, v2) and DG (`:16-54`, v1): the request page plus one by
  `query.Set`, stop on an empty page. Current page and total fields: XG (`:43-77`, v2); the request page and a
  total: XG (`:387-425`, v2); both on v1 in L's shape, UNCONFIRMED (PG-7).
- **Tests.** Goldens on both surfaces; `f13-page-number` and `f13-page-number-no-fields` pass on v1 and v2.
- **Commit:** `feat(go): page_number pagination on both surfaces (F23, F13)`. **Depends on:** 1392. **Waits on:**
  PG-7.

### Task 1394: Go `fake_page` (S)
- **Files.** v2: OG's `Page` (`:22-60`); v1: FG `SinglePage` (`:15-50`), with L's `HasMore` check when the scheme has
  `has_next_page` (L `:123-160`). The top-level-array form follows in 1396.
- **Tests.** Goldens on both surfaces; `f13-fake-page-object` passes on v1 and v2.
- **Commit:** `feat(go): fake_page pagination on both surfaces (F23, F13)`. **Depends on:** 1393. **Waits on:** PG-8.

### Task 1395: Go `offset` without a total, with a start field (M)
- **Files.** `constants/go-offset-page.constant.ts`: no total → GG `OffsetPageCDN` (`:854-900`, v2) and SL
  (`:14-60`, v1): `if length > 0 && next != 0`; `offset_count_start_field` → FG (`:211-255`, v1: `offset :=
  r.<Start>`), on v2 UNCONFIRMED (PG-7). Re-cite 1336's v1 offset with a total as composed (SL + FG), U-3.
- **Tests.** Goldens on both surfaces; `f13-offset-no-total` passes on v1 and v2; the offset process spec gains a walk
  with no total.
- **Commit:** `feat(go): offset pagination without a total on both surfaces (F23, F13)`. **Depends on:** 1394.

### Task 1396: Go top-level-array responses and header fields (M)
- **Files.** `is_top_level_array`: the items field tagged `json:",inline"` on v2 (GG `:756-757`) and
  `json:"-,inline"` on v1 (TG `:13-14`, SL `:14-15`); `from_header`: the value read `r.res.Header.Get("<Header>")` in
  `GetNextPage` and no struct field (TG `:38-44`, v1; RG `:44`, v2), an integer parsed with `strconv.ParseInt`
  (UNCONFIRMED: no pin reads an integer header). Remove those causes from both surfaces' problem lists.
- **Tests.** Goldens on both surfaces; `f13-fake-page` (array) and `f13-cursor-header` pass on v1 and v2.
- **Commit:** `feat(go): top-level-array and header pagination fields on both surfaces (F23, F13)`. **Depends on:**
  1395.

### Task 1397: Go nested fields (L)
- **Files.** A nested items, cursor, total or page field: one struct per holder named `<Page><Holder>` in the
  pagination package (GG `OffsetPageCDNLogsMeta`, `:961-975`; CG `CursorPaginationResultInfo`, `:312-336`; a holder
  of the items is generic, CG `V4PagePaginationResult[T any]`, `:17-36`), with its `RawJSON` and `UnmarshalJSON` in
  each surface's shape, and the read `r.<Holder>.<Field>`. Widens v1 from K's holder-only form; the declared-name
  check (`listDeclaredNames`) includes the holder structs.
- **Tests.** Goldens on both surfaces against GG and CG; `f13-nested-cursor` passes on v1 and v2.
- **Commit:** `feat(go): nested pagination fields on both surfaces (F23, F13)`. **Depends on:** 1396.

### Task 1398: Go body cursors and `continue_on_empty_items` (M)
- **Files.** `param_location: body`: v1 `option.WithJSONSet("<param>", next)` (SL `:739-744`); v2 per PG-4.
  `continue_on_empty_items`: `GetNextPage` without the empty-page check and the auto-pager's `Next` looping over
  empty pages (MG `:91-115`, v2; TG `:82-102`, v1), form seen, key UNCONFIRMED (PG-3). F13's I1 stays.
- **Tests.** Goldens on both surfaces; `f13-body-location` and `f13-acceptance-4-b` pass on v1 and v2.
- **Commit:** `feat(go): body cursors and continue_on_empty_items on both surfaces (F23, F13)`. **Depends on:**
  1397. **Waits on:** PG-3, PG-4.

### Task 1399: pagination close (S)
- **Files.** [F13](../../02-spec/f13-pagination.md) dated status: acceptance 1–5 hold in every target; the per-kind
  UNCONFIRMED list; F22 and F23 notes; the appendix §B U-rows closed or kept with owners; no `f13-*` scenario keeps
  a `notWritten` exception for Python or Go (a recorded divergence, PG-2, is not one).
- **Tests.** The Python and Go conformance e2e specs with their final counts; `pnpm harness`; the support matrix
  `--check` after 1370.
- **Commit:** `docs(wiki): pagination complete in Python and Go (F13, F22, F23)`. **Depends on:** 1388, 1398.

---

## 4. Open decisions for the maintainer

| # | Question | Options | Recommendation |
|---|---|---|---|
| PG-1 | `cursor_url` from a `Link` header: no Python or Go pin shows one | (a) write it by analogy with TypeScript (`rel="next"`), UNCONFIRMED; (b) keep it refused with a row | **(a)**: the ruling asks for every option, and the field form is seen in both languages |
| PG-2 | Backward paging (`previous_cursor_id_param`, `previous_cursor_param`) in Go: every Go pin pages forward only (OG, L, SL declares the previous field and never sends it) | (a) write the forward page, the previous parameter a plain method parameter, `f13-backward` a recorded Go divergence; (b) invent backward paging; (c) refuse the scheme | **(a)**: it matches what Stainless writes |
| PG-3 | `continue_on_empty_items`: the form is seen in MP, TP, MG, TG, but no config pairs it with the key | (a) write that form, its key marked UNCONFIRMED; (b) keep it refused | **(a)**; F13's I1 refusal (no stop field) stays |
| PG-4 | A body-located cursor on Go v2 (MG sends its `BodyCursorPage` cursor in the query; SL (v1) and every Python twin send the body); and a previous cursor in the body in Python (no pin) | (a) v2 `option.WithJSONSet` as SL, UNCONFIRMED on v2; Python `PageInfo(json=…)` for the previous cursor, UNCONFIRMED; (b) copy MG's query form on v2 | **(a)**: F13 contract 3 and the Python twin agree; MG's config is not pinned, so its scheme may not be body-located |
| PG-5 | A scheme `description` in Python: no pinned page class has a docstring | (a) accept it and write nothing, as Go does; (b) write a class docstring, UNCONFIRMED; (c) keep it refused | **(a)** |
| PG-6 | `max_per_page` as a response field (F13: effect UNCONFIRMED, docs only) | (a) a plain page field with no behaviour; (b) keep it refused | **(a)** |
| PG-7 | Forms with no pin on one surface or language: Go v1 `cursor_url` and `page_number` with page fields, Go v1 `cursor` with `has_next_page`, Go v2 offset start field, Python `page_number` with the request page and a total | (a) port the seen form into the other shape, UNCONFIRMED, as 1336 did; (b) refuse on that surface | **(a)**: the ruling asks for both surfaces |
| PG-8 | Admit OG, openai-go `v2.7.1` (2025-09-29, bot commit, bannered, before the generator switch), though go-observed v1-3 rejected openai-go at the later `e75e3aa` | (a) admit it under the M4 rule; (b) reject it, leaving Go v2 `cursor_id` and `fake_page` UNCONFIRMED | **(a)**: the rejection was about the later tree, not the release |
| PG-9 | RG (kernel-go-sdk) has a hand-edited `OffsetPagination` in its bannered file | (a) keep RG as corroboration of its `PageTokenPagination` only; (b) drop it, leaving the v2 header field composed (TG v1 + v2 shape) | **(a)** |
