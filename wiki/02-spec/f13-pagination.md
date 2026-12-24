---
id: F13
title: Pagination
status: built
area: runtime
phase: 1
depends_on: [F6, F7, F10]
stainless_keys: [pagination, "pagination[].name", "pagination[].type", "pagination[].description", "pagination[].request", "pagination[].response", "pagination[].param_location", "pagination[].continue_on_empty_items", "resources.*.methods.*.paginated", x-stainless-pagination-property, x-stainless-pagination-property.purpose, x-stainless-pagination-property.from_header, x-stainless-pagination-property.is_top_level_array, x-stainless-pagination-property.required]
open_in_later_phase:
  - criterion: `continue_on_empty_items` with no stop field: the refusal is correct and stays
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
---

# F13 — Pagination

**Area: runtime · Phase 1 · Stainless parity: full (`fake_page` UNCONFIRMED)**

Stainlex is an open-source SDK generator that rebuilds Stainless and reads an unchanged `stainless.yml`
natively. A **pagination scheme** is a named page shape. It maps request and response fields to
**purposes** so that the SDK knows how to fetch the next page. List methods then return a typed page that
the user can iterate item by item across every page, or step through by hand.

**Must do**
- **Declare schemes.** `pagination` is one scheme or a list of them. Each scheme has:
  - `name`
  - `type`: `offset`, `cursor`, `cursor_id`, `cursor_url`, `page_number` or `fake_page`
  - `request` and `response`, written as OpenAPI-style property maps
  - optional `param_location` (`query`, the default, or `body`)
  - optional `description`
  - optional `continue_on_empty_items` (default false)
- **Assign purposes.** Each property's role comes from its `x-stainless-pagination-property` block,
  which can hold `purpose`, `from_header`, `is_top_level_array` and `required`. Valid purposes by type:

| Type | Request purposes | Response purposes |
|---|---|---|
| all | — | `items` (required), `has_next_page`, `max_per_page` |
| `offset` | `offset_count_param` | `offset_total_count_field`, `offset_count_start_field` |
| `cursor` | `next_cursor_param`, `previous_cursor_param` | `next_cursor_field` |
| `cursor_id` | `next_cursor_id_param`, `previous_cursor_id_param` | `cursor_item_id` (on the item) |
| `cursor_url` | — | `cursor_url_field` |
| `page_number` | `page_number_param` | `current_page_number_field`, `total_page_count_field` |

  - A purpose used on the wrong type is `Pagination/UnusedPurposeConfig` (Error).
  - A duplicated purpose is `Pagination/DuplicatePurpose` (Error).
  - A non-array `items` is `Pagination/UnsupportedItemsSchemaType` (Error).
  - A non-boolean `has_next_page` is `Pagination/ExpectedHasNextPageToBeBoolean` (Error).
  - An ambiguous property is `Pagination/MissingProperty` (Error).
- **Match methods to schemes.**
  - A method named `list_*` is paginated automatically when exactly one scheme matches its request
    parameters and response fields by name and type.
  - A method named plain `list` is matched too. The pagination guide names only `list_`, but the
    config reference matches every method, and real configs opt plain `list` out with
    `paginated: false` (raw 09 §15).
  - `paginated: true` opts any other method in. `paginated: <name>` pins one scheme.
  - Matching outcomes:
    - several schemes match: `Method/MatchedMultiplePages` (Warning)
    - `paginated` set but nothing matches: `Method/PaginatedWithoutMatchingScheme` (Warning)
    - a pinned scheme that does not fit: `Method/ExpectedMatchPaginationScheme` (Warning)
    - no scheme configured at all: `Pagination/NotConfigured` (Note)
  - APIs whose items key varies need one scheme per key.
- **Locate fields anywhere.**
  - Fields may be nested inside response objects.
  - `from_header` reads a value from a response header, such as `Link` for `cursor_url`.
  - `is_top_level_array` marks a response body that is itself the item array.

**Target contract** (tested by [F20](f20-target-contract.md))
1. **Iteration is lazy.**
   - The first page is fetched by the call.
   - The next page is fetched only when the user iterates past the last item already received.
   - An error on any page fetch is raised at that point of iteration ([F16](f16-errors.md)), and every
     page fetch is retried under [F12](f12-retries-timeouts-idempotency.md).
2. **Next-page rules.** "Stop" means `has_next_page()` returns false. The general rules apply to every
   type:
   - An empty `items` array stops, unless `continue_on_empty_items: true`.
   - A `has_next_page` field equal to `false` stops.

   Then, by type:
   - **cursor.** Stop when `next_cursor_field` is null or empty. Otherwise resend the original request
     with `next_cursor_param` set to that cursor.
   - **cursor_id.** Resend with `next_cursor_id_param` set to the last item's `cursor_item_id`.
     - If the original request set `previous_cursor_id_param`, page backwards from the first item
       instead.
     - This behaviour is confirmed in lithic-node (S26).
   - **cursor_url.** Stop when the URL from the field or header is absent. Otherwise fetch that URL,
     whose query is authoritative.
   - **offset.** The next offset is the start offset plus the number of items received. The start offset
     is `offset_count_start_field` when present, otherwise the request's offset. Stop when
     `offset_total_count_field` is present and has been reached.
   - **page_number.** The next page is the current page plus one. The current page is
     `current_page_number_field` when present, otherwise the request's page. Stop when
     `total_page_count_field` is present and has been reached.
   - The per-type stop rules for offset and page_number are a stainlex contract. Stainless's exact rules
     are UNCONFIRMED; only the empty-items and `has_more` rules are confirmed in code (S21, S26).
3. **Parameter placement.** With `param_location: body`, the next-page parameters are written into the
   JSON body rather than the query.
4. **Manual control.** Every page exposes:
   - its items;
   - `has_next_page()`;
   - `get_next_page()`, which raises a client error when there is no next page;
   - the raw response.
5. **No duplicate or skipped items.** On an unchanged dataset, auto-iteration yields exactly the items
   that manual page-by-page fetching yields, in the same order.
6. **`fake_page`** is listed in Stainless's config reference but never described. Stainlex treats it
   ([D18](../06-decisions/decision-log.md)) as a single page that never has a next page. That mirrors lithic-node's `SinglePage` class
   (S26), and the treatment is UNCONFIRMED.

**Per-language surface**
- **TypeScript:** `for await (const a of client.accounts.list())`. The page has `hasNextPage()`,
  `getNextPage()` and `iterPages()`. An unawaited list call is itself async-iterable.
- **Python:** `for a in client.accounts.list()` (`async for` on the async client). The page has
  `has_next_page()`, `get_next_page()`, `next_page_info()` and `iter_pages()`.
- **Go:** a separate auto-paging method returning an iterator. The name is specified by [F23](f23-go.md).

**Stainless behaviour honoured**
- The scheme keys, purposes and `continue_on_empty_items` come from S3. Type descriptions, matching,
  `from_header`, `is_top_level_array` and `param_location` come from S4. Codes come from S9.
- The empty-items-stops rule, `has_more`, and backward `ending_before` paging were confirmed in
  lithic-node and lithic-python (S21, S26).
- Raw 02 calls `cursor_id` the recommended default.
- The guide (S4) lists five types. The reference (S3) adds `fake_page`.
- `max_per_page` is a documented purpose (S3), but its runtime effect is UNCONFIRMED. Stainlex records
  it in the SDK model, and target writers use it only in docs until it is confirmed.
- Reference: [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md).

**Out of scope**
- GraphQL-style connection pagination.
- Server-side cursors that need a session.

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S4: https://www.stainless.com/docs/sdks/configure/pagination/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- S21, S26: lithic-python `_base_client.py` and lithic-node `src/core/pagination.ts`, retrieved 2026-10-28.

**Acceptance** (conformance scenarios)
1. A `cursor_id` list over 25 items with a page size of 10 yields 25 items after exactly 3 requests,
   using `starting_after=<id of item 10>` and then `<id of item 20>`.
2. A cursor page with `has_more: false` and 10 items stops after one request.
3. A `cursor_url` scheme with `from_header: Link` follows the header URL, and stops when it is absent.
4. An empty first page stops immediately. With `continue_on_empty_items: true`, it fetches the next page.
5. A method `list_cards` with no `paginated` key, whose response matches the only scheme, is paginated
   in every target.

**M1b status** (2026-11-03, `in-progress`). M1b task 43 built F13 for TypeScript:
- The config's `pagination` (one scheme or a list) is read into the SDK model's schemes, each
  fragment's `x-stainless-pagination-property` through the one reader F8 uses. All five checks
  above raise their codes at the config key. A scheme without `items` or without the field its kind
  pages by is `Config/NotYetHonoured`, because stainlex does not infer an untagged field's purpose
  (UNCONFIRMED).
- Methods are matched as above. Fields are compared by type family, and a fragment with no `type`
  fits any field (UNCONFIRMED). A method whose response is unwrapped from an envelope (by
  `unwrap_response` or `settings.unwrap_response_fields`) is not paged: when a scheme would page it
  but for the unwrap, that is `Config/NotYetHonoured` (Error) at the method (ruling T43-a). Only the
  next-page parameters and the items array are compared then, since the envelope's other fields are
  not in the SDK model (UNCONFIRMED). `Pagination/NotConfigured` is raised once, when a method would
  be matched but no `pagination` exists, or it is an empty list (UNCONFIRMED: the catalogue does not
  say when it fires).
- TypeScript ships `AbstractPage` and `PagePromise` in the runtime's `core/pagination.ts`, in the
  reference SDK's shape (raw 09 [AN]), only in an SDK with a scheme. The page classes are generated
  into `src/pagination.ts`, which also re-exports `./core/pagination`, so `<pkg>/pagination` offers
  everything the reference's does (ruling T43-b). **Known cost of R25:** the runtime owns
  `core/pagination.ts`, so `<pkg>/core/pagination` lacks the per-scheme classes the reference keeps
  there. A paginated method returns `PagePromise<Page<Item>, Item>` through the client's
  `getAPIList` or `requestAPIList`.
- `has_next_page: false` is checked when the next request is formed, so `getNextPage()` raises on
  the last page as contract 4 requires. A `Link` header is read for its `rel="next"` target
  (UNCONFIRMED). The single scheme of the one-scheme form is named `page` when it sets no name
  (UNCONFIRMED). `required` only drops the `?` from the field's declaration (UNCONFIRMED).
- An `offset` page that is empty under `continue_on_empty_items` advances by the requested page size
  (its `max_per_page` parameter); with none known, paging stops (UNCONFIRMED, ruling T43-c). This
  applies only to a scheme with a stop field: without one, `continue_on_empty_items` is refused (I1).
- A `cursor_url` next URL is requested as given, absolute URLs included, so the client's
  authentication headers go to whatever host the field or `Link` header names. The reference SDK's
  absolute-URL handling does the same.
- Go (M18, 2026-12-23) reads the `Link` header's `rel="next"` target as TypeScript does (the target only
  inside `<...>`, links split only outside the brackets, the first link whose space-separated `rel`
  holds the token `next` wins, so `rel="prev next"` is next and `rel=nextfoo` is not, a value not in
  the `Link` form is the URL itself; ruling R34, UNCONFIRMED, U-28) and merges
  its query over the request's, as its field form does (SG `packages/pagination/pagination.go:56-65`)
  and as the pinned Python base client merges a next URL's query over the call's (anthropic-sdk-python
  `_base_client.py:200-216@40155da`). So `f13-acceptance-3` is a recorded Go divergence: the second request
  keeps the call's `limit=2` beside `page=2`.

Still to build: Python and Go; the per-item `<Items>Page` type alias the reference declares beside
each list method; `max_per_page` in docs.

**M1b status** (2026-11-04, task 48). Acceptance 1–5 pass in TypeScript as `f13-acceptance-N`
(task 43). Acceptance 5 says "in every target", so Python and Go hold it open
([F22](f22-python.md), [F23](f23-go.md), phase 2). Left for M2, owner F13 ([pending work](../05-roadmap/pending-work.md) §2): the per-item
`<Items>Page` alias and `max_per_page` in docs; a method a scheme would page but whose response is
unwrapped (ruling T43-a); the `x-stainless-pagination-property` keys other than `purpose` on a spec
schema; and `continue_on_empty_items` on an `offset` or `page_number` scheme with no stop field
(`has_next_page`, or the total or page count), which is refused with `Config/NotYetHonoured` (Error)
at the key since the M1b final fix wave (I1): the scheme still pages, and an empty page stops it, so
the SDK never requests forever.

**M2a status** (2026-11-07, protocol tasks 53–55). This supersedes the "Still to build" line above for the
alias and `max_per_page`, which are built; Python and Go stay open.
- **`Pagination/MissingProperty`** (Error) is raised at `pagination[<i>].response` or `.request` when no
  property carries `items`, or a purpose the kind needs to form its next request. It replaces
  `Config/NotYetHonoured` in exactly that case (task 53; trigger UNCONFIRMED, S9 says "ambiguous property").
- **Spec-schema keys.** `x-stainless-pagination-property` keys other than `purpose` on a spec schema stay
  `Config/NotYetHonoured` (Note), so nothing is silent (P1). Honouring them moves to M3 (OD-7): schemes are
  built once while the overlay needs a per-method schema, and a spec-wide match by wire name is ambiguous.
- **The `<Items>Page` alias** (task 54). Each list method's resource file declares
  `export type <Items>Page = <Scheme><<Item>>`, exported from the resource namespace and the resources index;
  a client method's alias goes in `top-level.ts`. The claim is per resource file: the first scheme for an
  item takes the alias, and a later scheme for the same item in that file gets none and a `Name/Collision`
  Warning (OD-11, UNCONFIRMED). A declared model of the alias's name is `Model/GeneratedNameClash` (Error),
  and an inline item type gets no alias. A `max_per_page` field's doc starts "The most items one page can
  hold."
- **Kept refused, with owners.** T43-a (a method a scheme would page whose response is unwrapped) stays
  `Config/NotYetHonoured` (Error), owner F13 (M2-Q39). `continue_on_empty_items` on an `offset` or
  `page_number` scheme with no stop field stays refused (I1), owner F13: honouring it needs a documented stop
  rule.
- **Conformance** (task 55). The `pagination` row holds 14 scenarios over the fixtures `pagination` (one
  scheme per item, so no OD-11 Warning) and `pagination-single`: `f13-acceptance-1`, `-2`, `-3`, `-4-a`,
  `-4-b`, `-5`, and `f13-offset`, `-page-number`, `-fake-page`, `-body-location`, `-backward`,
  `-page-error-retried`, `-auto-equals-manual` and `-cursor-url-query-authoritative`. Each passed on its
  first run and was proved to bite by a reverted mutation. Contract 4 (`getNextPage()` past the last page
  throws) needs a call shape the `pages` mode lacks, so the TypeScript writer test proves it. The writer's
  `f13-acceptance-N` tests are renamed descriptively (D66).
- **`wire.models.list.page-result`** stays an expected parity failure, and is not promoted. Read
  statically (task 55 ran no parity): the derived parity `stainless.yml` has no `pagination` block, so the
  generated `models.list` returns the plain body, while the reference returns a `Page` whose JSON also
  carries `options`, `response` and `body`. The gap is the parity config's M2 widening (derivation log, M2
  row), owner the parity gate, not F13.

**2026-11-10 (M3 task 234, D86): spec-schema keys are config placement only.** OD-7's premise, a spec
schema overriding a scheme's property, has no Stainless source. Stainless puts `from_header`,
`is_top_level_array` and `required` on `pagination[]` `request` and `response` fragments, "not in the spec
itself" ([OpenAPI extensions](../03-stainless-reference/openapi-extensions.md), line 85), and stainlex
already honours them there. On a spec schema only `purpose` is read. D86 re-owns the spec-schema overlay
(a per-method schema and a wire-name match) to **phase 2**, gated on evidence such as a real Stainless
spec carrying the keys on a schema; until then it would be a guess. The `Config/NotYetHonoured` Note is
kept (P1) and its message now says "config placement only". This replaces "Honouring them moves to M3"
in the M2a status above. No behaviour changed.

---

**Depends on:** [F6](f06-resources-and-methods.md), [F7](f07-models-and-naming.md),
[F10](f10-client-and-environments.md)
**Applies:** [P6, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 5 pass in TypeScript, the only phase 1 target, as the scenarios `f13-acceptance-1` to `-5` (`pagination` row); Python and Go re-check acceptance 5 in F22 and F23 (phase 2), as for [F17](f17-webhooks.md). Phase 2 and not holding the page: the spec-schema pagination overlay (D86, above), a method a scheme would page but whose response is unwrapped (T43-a), and `continue_on_empty_items` on a scheme with no stop field (OD-76).

**2026-11-10 (M4 task 308, D103): carry-over evidence verdicts.** Sources: recon R4 and R5 (pinned SHAs, retrieved 2026-11-10) and the [M4 design](../07-implementation/phase-2/m4-design-v1.md) §3.4 and §5. A file counts only under the provenance rule (design §3.4, D103 item 2: Stainless banner on a release before the generator switch; a bannerless runtime file only when identical across two independent same-vintage SDKs). "Phase 3" below means owner "phase 3, re-check on new evidence" (D103 item 4); the diagnostic or refusal stays. No status change.

- `continue_on_empty_items` with no stop field: PARTIAL (R5 §8; CF-TS `core/pagination.ts:31-35,134-166`). The docs give no rule for offset or page-number schemes without a stop field, so the refusal is correct and stays. Attributing OA's `NextCursorPage.hasNextPage` override to the flag is UNCONFIRMED. Owner: phase 3.

**2026-11-10 (M5c task 490, evidence triage).** Rule: [provenance appendix](../07-implementation/phase-2-plan-v1.md) (banner before any generator switch; a line in a generated file from a bot codegen commit; identical across independent SDKs). "Phase 3" means owner "phase 3, re-check on new evidence". Pins and citations: [M5 TypeScript pool](../07-implementation/phase-2/m5-typescript-pool-v1.md). 
- The spec-schema `x-stainless-pagination-property` keys and T43-a (a method a scheme would page whose response is unwrapped): **phase 3.** No spec was paired with a generated SDK, so neither rule can be read from output. The refusals stay.

**2026-11-10 (M5 task 493): page alias names.** The alias is `<Items><PageClass>`, with the item's last word plural and the page class the scheme's name in PascalCase (`CardsCursorIDPage` for `cursor_id_page`; `ModelInfosPage` for `page`), as three SDKs show (Anthropic, Lithic and Cloudflare; R4 listed four, but OpenAI is the exception: its pinned source (cf810ed5) ends the alias in `Page` whatever the class (`audit-logs.ts:38` `AuditLogListResponsesPage = ConversationCursorPage<...>`, `batches.ts:56` `BatchesPage = CursorPage<Batch>`); the cause (a config option or the generator vintage) is UNCONFIRMED, and stainlex follows the three SDKs that agree.) An inline item takes the method's response name and gets an alias too (supersedes the 2026-11-07 line that an inline item gets none). Two schemes for one item now name two aliases, so the per-file scheme claim and its `Name/Collision` for aliases are removed; `Model/GeneratedNameClash` still guards an alias name another declared or inferred type has.

**2026-11-11 (M5c task 495).** A paginated method returns through `getAPIList` only, with `method: '<verb>'` after the params entries for a list that is not a `GET` (OA `cf810ed5` `vector-stores.ts:113-118`); generated code no longer calls `requestAPIList`. A page class takes its response interface as the body (`core/pagination.ts:148`).

**Update 2026-11-13 (M5 task 412, Python).** The Python writer writes `pagination.py` for an SDK with a scheme: a `Sync<Name>` and
`Async<Name>` page class per scheme, named by the scheme's configured name in PascalCase (`cursor_page` is
`SyncCursorPage`). Only three kinds have an observed page, so only they are written: `cursor` (A `pagination.py:13-47,108-113@40155da`,
with a previous cursor when the scheme has one), `cursor_id` (L `pagination.py:14-55@a345491`; a scheme with no previous
parameter is that page's forward half alone, UNCONFIRMED) and `fake_page` (L `pagination.py:98-120@a345491`). Every other shape is
refused with `Unsupported/NotYetWritten` at `pagination[<i>]`: `offset`, `page_number` and `cursor_url` schemes (no observed Python
page), `continue_on_empty_items`, a `description`, a previous cursor sent in the body, a field read from a header or nested, a
response that is itself the item array, and a field with any other purpose. A body-located forward cursor is written as
`PageInfo(json=...)`, which the base client takes (UNCONFIRMED: no page shows it). Which of A's optional `has_more` and L's required
one a field's `required` flag selects is UNCONFIRMED. Only A has a bannered `pagination.py` of the three SDKs the task named
(O and I have none); L, the lithic pin, supplies `cursor_id` and `fake_page` and is the controller's to confirm.

**Update 2026-11-14 (M5 task 434, Python).** Paginated methods are written, and `page_number` joins the written kinds.
- **Methods.** A paginated method returns `Sync<Page>[Item]` through `self._get_api_list(path, page=..., [body=...,]
  options=..., model=Item)`, adding `method="post"` for a POST. Its async twin is a plain `def` with no `await`, which returns
  `AsyncPaginator[Item, Async<Page>[Item]]` (A `resources/models.py:89-152,220-283@40155da`; H
  `resources/workspaces/peers/peers.py:154-173,524,537,570-576@9be4f05`, with `model=` and `method="post"` at `:171-172`).
  openai-python 2.54.0 shows the same shape but is Castiron, a lead only (ON-66).
  - A method whose scheme is refused is still written. The scheme's own `pagination[<i>]` refusal blocks the SDK, so there is
    no second refusal at the method.
  - Refused: a paginated stream, a body or response that is not JSON, a verb other than GET or POST, and an item that is not a
    declared model.
- **`page_number`** is written from honcho-python-core (H, `pagination.py:13-37@9be4f05`, banner on line 1, a four-line
  pre-stlc `.stats.yml`), whose config scheme `page` is paired with it at `plastic-labs/honcho-stainless-config@d0fe5dad`
  (`openapi.stainless.yml:136-165`). The next page is the current page field (or 1 when that field is missing) plus one.
  Paging stops once the total page count field is reached. A scheme without either field has no observed page and is
  refused, since H never reads the page from the request.
  - The fixture's `numbered_page` has no current page field, so it stays refused.
  - The page's fields now follow config order around the items field, as H puts `total` before `items`. This is observed in
    H alone, since A's and L's configs are not pinned.
  - A response field with no purpose (H's `total` and `size`, `openapi.stainless.yml:136-165`) is a plain `Optional[T] = None` field of the page, in config order (`H pagination.py:13-17`, `@9be4f05`; task 1321). It was refused before.
- **Still refused, with no pinned Python page** (re-owned on F22 for gate 425's `notWritten` list):
  - `cursor_url`;
  - a top-level-array response;
  - `continue_on_empty_items`;
  - a `page_number` scheme with no current page or total page count field.

  The Stainless-bannered `pagination.py` files of A, L and H show none of these. openai-python 2.54.0's (a lead only, ON-66)
  shows none either. F13 acceptance 5 holds for Python: `pagination-single`'s `list_cards` walks 25 items in 3
  requests, and that check is pytest, not the conformance runner.

**Update 2026-12-23 (M18 task 1336, Go).** The Go writer writes an `offset` scheme on both surfaces, as
`OffsetPage[T]` and `OffsetPageAutoPager[T]` named from the config scheme (`offset_page`), as for the other page kinds.
- **Seen (v2).** gcore-go `OffsetPage` (GG `packages/pagination/pagination.go:124-230@b5bb6af9`, pinned in
  [reference SDKs v3](../03-stainless-reference/reference-sdks-v3.md), U-3): `GetNextPage` returns no page on an empty page,
  reads the request's `offset` (`0` when absent), adds the items received, and sends the sum while it is below the total
  and not `0`, else stops. GG's `OffsetPageFastedgeApps` (`:233`) confirms that the type is named from the scheme. This is
  the offset rule above, with its stop on the total; the stop on an empty page is the general rule.
- **UNCONFIRMED.** A v1 offset page: no pinned v1 Go SDK has one, so v1 writes the same `GetNextPage` lines in L's v1
  page shape. GG tags its total `api:"required"`; the Go v2 page keeps A's rule of no `required` tag, since GG's config is
  not pinned.
- **Refused** (no pin): an offset scheme with no `offset_total_count_field`, with `offset_count_start_field`,
  `has_next_page` or any other response field, a request field of another purpose, or a total or offset that is not a
  plain integer; `continue_on_empty_items`, a body offset and nested or header fields as before.
- **Conformance** (maintainer ruling (a)). `f13-offset` moved from the `pagination` fixture, whose other schemes Go
  refuses, to its own `pagination-offset` fixture (the `offset_page` scheme alone). It passes for Go on v1 and v2;
  Python's `notWritten` exception was removed by task 1326 (update below). Process specs also walk the offset pages in Go on both
  surfaces (three pages, a stop on the total and on an empty page).
- **One fixture per kind and option** (2026-12-23, M18 task 1381). Every `f13-*` scenario now runs on a fixture that
  holds only its own scheme, so a target that refuses another kind never refuses it: `pagination-cursor-id`,
  `-cursor-page`, `-body-cursor`, `-cursor-url` (a body next URL), `-cursor-url-header` (`Link`), `-page-number`,
  `-page-number-no-fields`, `-fake-page` (an object), `-fake-page-array`, `-continue-on-empty`, `-offset-no-total`,
  `-cursor-header` (`X-After-Cursor`) and `-nested` (`result_info.cursor`). Five scenarios were added:
  `f13-fake-page-object`, `f13-page-number-no-fields`, `f13-offset-no-total`, `f13-cursor-header` and
  `f13-nested-cursor`. TypeScript passes all 19. Each `notWritten` exception names only its own scheme's refusal and
  the M18 task that lifts it; the split alone lifts `f13-acceptance-2` and `-4-a` on Go v2, `f13-nested-cursor` on Go
  v1 (K's nested form) and `f13-fake-page-object` in Python.

**Update 2026-12-23 (M18 task 1326, Python).** `offset` is written, from gcore-python (GP `a64efa11`,
`src/gcore/pagination.py:91-144`, seen in task 1310, U-3): `Sync<Name>`/`Async<Name>` with the items and the
`offset_total_count_field` as fields; `next_page_info` reads the request's `offset_count_param` (0 when it sent none, a
`ValueError` when it is no integer), adds the items received, and requests that offset while it is below the total, as
GP does with `results`/`count`. An empty page ends the list before that, through the base page's `has_next_page`, so
the contract's stop rules (on the total, on an empty page) both hold. A total field that may be missing (no `required`
in its pagination block, as in the Spotify and conformance fixtures) stops the list only when present and reached, like
the `page_number` page's total (UNCONFIRMED: GP's `count` is required). Still refused for Python: an offset scheme
without `offset_total_count_field` (`paginationCursor`), one with `offset_count_start_field` (GP reads the start from the
request alone; `paginationField`), and one sent in the body (`paginationOffsetInBody`), none of which a pin shows. On the `pagination-offset` fixture `f13-offset` is written and run for Python too, its `notWritten`
exception removed.

**Update 2026-12-23 (M18 task 1383, Python).** `cursor_url` is written, from spotted-py (SP `b51a3cc6`,
`src/spotted/pagination.py:15-52`, [reference SDKs v4](../03-stainless-reference/reference-sdks-v4.md) §2.1): the URL
field is `Optional[str] = None`; `next_page_info` returns `None` when it is `None`, else `PageInfo(url=httpx.URL(url))`.
The generated page equals SP's lines for SP's fields. **Divergence from contract 2:** the Stainless Python base client
lays the next URL's query over the call's (A `_base_client.py:200-216@40155da`, H `:191-207@9be4f05`), so a call key
the URL leaves out is carried over; `f13-cursor-url-query-authoritative` and `f13-acceptance-3` record it as a Python
divergence. **UNCONFIRMED (PG-1, U-21):** a URL field read from the `Link` header, which no Python pin shows, is set by the
page's `build` classmethod (TP's form, `src/modern_treasury/pagination.py:43-52@2ea32535`) from the header's
`rel="next"` target through httpx's `Response.links`, by analogy with the TypeScript writer. On `pagination-cursor-url`
and `pagination-cursor-url-header` both scenarios are run for Python, their `notWritten` exceptions removed. The Python page writer is split per kind since task 1382 (no output change).

**Update 2026-12-23 (M18 task 1384, Python).** `page_number` is written without its page fields
([reference SDKs v4](../03-stainless-reference/reference-sdks-v4.md) §2.1). With a current page field, with or without a
total, the page is llama-parse-py's (LP `a1c45653`, `src/llama_cloud/pagination.py:212-234`, which H's page already
was): the current page, `1` when `None`, plus one, stopping when the total is present and reached (no stop line without
a total field). With neither field, gcore-python's (GP `a64efa11`, `src/gcore/pagination.py:315-329`; CP the same):
`last_page = cast("int | None", self._options.params.get("page")) or 1`, then `last_page + 1`, an empty page ending the
list. With the request page and a total but no current page field, GP's request read and LP's total stop together
(composed, **UNCONFIRMED**, PG-7, U-22). The generated pages equal GP's and LP's lines. A `page_number` scheme with no
current page field sent in the body is refused (`paginationPageInBody`: no page reads the page from the request body).
`f13-page-number` and `f13-page-number-no-fields` are run for Python, their `notWritten` exceptions removed.

**Update 2026-12-23 (M18 task 1385, Python).** `offset` is written without a total and with a start field
([reference SDKs v4](../03-stainless-reference/reference-sdks-v4.md) §2.1). With no `offset_total_count_field`, the
page is gcore-python's `OffsetPageCDN` (GP `a64efa11`, `src/gcore/pagination.py:435-463`): the request's offset plus
the items received is always requested, and an empty page ends the list. With `offset_count_start_field`, the page is
llama-parse-py's (LP `a1c45653`, `src/llama_cloud/pagination.py:26-55`): `offset = self.<start>` (no next page when it
is `None`), then the next offset while it is below the total, with no next page when the total is `None`; with a start
field and no total, the next offset is always requested (composed, **UNCONFIRMED**, U-47). The generated pages equal GP's and
LP's lines. A scheme sent in the body stays refused (`paginationOffsetInBody`), as does F13's I1
(`continue_on_empty_items` with no stop field, `Config/NotYetHonoured` in the SDK model). `f13-offset-no-total` is
run for Python, its `notWritten` exception removed.

**Update 2026-12-23 (M18 task 1386, Python).** A response that is the item array itself (`is_top_level_array`) and a
field read from a header (`from_header`) are written through the page's `build` classmethod
([reference SDKs v4](../03-stainless-reference/reference-sdks-v4.md) §2.1): `cls.construct(None, **{**(cast(Mapping[str, Any],
data) if is_mapping(data) else {"<items>": data}), "<field>": response.headers.get("<Header>")})`, with `_BaseModelT` declared
before `_T` (GP `a64efa11`, `src/gcore/pagination.py:400-406`; TP `2ea32535`, `src/modern_treasury/pagination.py:14,
19-52`). An integer header goes through `maybe_coerce_integer` (TP `:49`), a boolean through `maybe_coerce_boolean`
(**UNCONFIRMED**, U-23: TP has none); both helpers are in the Python runtime's `_utils`. A header field of any other
type stays refused (`paginationField`). The generated top-level-array page equals GP's lines. `f13-fake-page` and
`f13-cursor-header` are run for Python, their `notWritten` exceptions removed.

**Update 2026-12-23 (M18 task 1387, Python).** A response field nested in another (the items, a cursor, a total or any
page field) is written as Cloudflare's and gcore's pages write it ([reference SDKs v4](../03-stainless-reference/reference-sdks-v4.md)
§2.1): each holder is its own model named `<Page><Holder>` (`class CursorPaginationResultInfo(BaseModel)`; the holder
of the items is `class V4PagePaginationResult(GenericModel, Generic[_T])`), every field of a holder
`Optional[...] = None`, the page field `Optional[<Holder>] = None`, an inner holder declared before the one that holds
it, and each holder listed in `__all__` before its page classes; the field is read through an `is not None` check at
each level (CP `528eb8e8`, `src/cloudflare/pagination.py:9-36,41-69,135-163,189-218`; GP `a64efa11`,
`src/gcore/pagination.py:497-531`, whose nested total ends the list when missing). The generated pages equal those
lines. A nested request or header field stays refused (`paginationField`). A holder named as another name
`pagination.py` binds (an import such as `PageInfo`, or any scheme's class) is refused (`paginationHolderName`); a
declared model is no clash (R39). A camelCase items or holder wire name is aliased as a model field is
(**UNCONFIRMED** for a page, U-48); `build` keys by wire name. `f13-nested-cursor` runs for Python.

**Later dated notes.** The 2026-12-23 updates of M18 task 1388 (Python, the last refused options) and task 1398 (Go,
body cursors) moved to [F13 dated notes](f13-pagination-notes.md) to keep this page under its budget.

**Note, 2026-12-24 (M18 net effect).** M18 (Python and Go gaps): Python and Go write every pagination kind and option the pinned SDKs show, on both Go surfaces (tasks 1326, 1378 to 1379, 1383 to 1398; the status tables and U-38 to U-49 are closed in 1399), plus a Go page item from an undeclared `allOf` object (1434, U-50). The compositions no pin shows are marked UNCONFIRMED in the register. See the [M18 proof page](../07-implementation/phase-3/m18-python-go-gaps-proof-v1.md).

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 1 open entry in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.
