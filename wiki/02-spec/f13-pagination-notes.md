---
id: F13
title: Pagination dated notes
status: notes
area: runtime
phase: 2
depends_on: [F13]
stainless_keys: []
---

# Pagination: dated notes (M18)

Dated notes moved out of [Pagination](f13-pagination.md) to keep that page under the 400-line budget. Front matter and
`stainless_keys` stay on the main page. The notes below are verbatim.

**Update 2026-12-23 (M18 task 1388, Python).** The last refused options are written. `continue_on_empty_items`
overrides `has_next_page` to return `self.next_page_info() is not None` (seen: TP `2ea32535`,
`src/modern_treasury/pagination.py:31-33`; MP `baf83a03`, `src/metronome/pagination.py:87-89`; the key behind the form
is **UNCONFIRMED**, PG-3, U-24), after a `has_next_page` field that is `False` when there is one (**UNCONFIRMED**, U-49, as
TypeScript, R39); F13's I1 refusal (no stop field) stays in the SDK model. A scheme `description` is accepted and
written nowhere, as no pinned page class has a docstring (PG-5, **UNCONFIRMED**, U-27). A `max_per_page` response
field is a plain page field with no behaviour (PG-6, **UNCONFIRMED**, U-26; TP's `per_page`, `:21`). A next cursor
sent in the body is `PageInfo(json={...})`, now seen (MP `:97`; LP `a1c45653`, `src/llama_cloud/pagination.py:319`; ZP
`af5259da`, `src/zeroentropy/pagination.py:39`); a previous cursor sent in the body is sent the same way and its
parameter read back from the JSON body, `is_mapping(self._options.json_data) and
self._options.json_data.get("<param>")` (**UNCONFIRMED**, PG-4, U-25). The generated TP page and LP body page equal
the pinned lines. The rows `paginationContinueOnEmpty`, `paginationDescription` and `paginationPreviousCursorInBody`
are removed. `f13-acceptance-4-b` is run for Python, its `notWritten` exception removed; `f13-body-location` passes.

**Update 2026-12-23 (M18 task 1398, Go): body cursors.** A forward-only `cursor` scheme with `param_location: body`
is written on both surfaces, on POST, PUT or PATCH (a verb with no body is refused, ruling R43): `GetNextPage`
sets the next cursor on the cloned request with `option.WithJSONSet("<param>", next)`, SL's line (`packages/pagination/pagination.go:739-744@ae48daa2`, v1; the same
line on v2 is UNCONFIRMED, PG-4, U-35). A body-located previous cursor and a body parameter on another kind stay
refused. The pinned runtime does not send that line's edit: H's `Clone` drops `Body` and its `Execute` keeps the
request's built body (H `internal/requestconfig/requestconfig.go:394, 575-599@8dd4897`). By ruling R33 the Go runtime
departs from H, UNCONFIRMED: `Clone` keeps `Body`, and `WithJSONSet`/`WithJSONDel` discard the request's built body so
that `Execute` attaches the edited one; a retry resends the whole edited body. `f13-body-location` passes on Go v1 and v2.

## Status 2026-12-24 (M18 task 1399): what Python and Go write, per kind and option

Read from the writers (`packages/targets/python/src`, `packages/targets/go/src`) and the scenarios
(`packages/conformance/scenarios/pagination/f13-*.yml`), not from the dated notes above. Acceptance 1 to 5 hold in
TypeScript, Python and Go. No `f13-*` scenario keeps a `notWritten` exception for Python or Go; the only divergences
in the scenarios are the two recorded below. The U numbers are in the
[UNCONFIRMED register](../07-implementation/phase-3/m18-python-go-gaps-design-appendix-v1.md) §B. This task ran no
e2e: the counts are CI's.

| Kind and option | Python | Go v2 | Go v1 |
|---|---|---|---|
| `cursor`, forward | A's page (`A pagination.py:13-47@40155da`) | A's `Page`, `TokenPage`, `PageCursor`; GG's `CursorPageWaap` | K's next-cursor page |
| `cursor`, previous cursor | sent when the request carried its parameter | same | declared, never sent (PG-2) |
| `cursor`, `has_next_page` | `False` stops it | a false value stops it (A `:52`) | L `:46` composed with K (U-30) |
| `cursor`, in the body | `PageInfo(json=...)`; previous cursor too (U-25) | `option.WithJSONSet` on POST, PUT, PATCH (U-35) | SL's `WithJSONSet`; other verbs refused |
| `cursor_id` | L's page, forward and back | OG's `CursorPage`, and back (R-G, no Go pin) | L's `cursor_id` page, and back (R-G, no Go pin) |
| `cursor_url`, a body field | SP's `PageInfo(url=...)` | SG's lines | SG's lines in L's shape (U-29) |
| `cursor_url`, `Link` header | `build` through httpx `links` (U-21) | `rel="next"` token (U-28) | same (U-28) |
| `cursor_url`, `has_next_page` | the page's override (`A pagination.py:26-31@40155da`) | composed stop (U-46) | composed stop (U-46) |
| `page_number`, no fields | GP: the request's page plus one | GG's, DG's | DG's |
| `page_number`, current page or total | LP's page | XG's | XG's lines in L's shape (U-31) |
| `page_number`, request page with a total | GP and LP composed (U-22) | XG's | XG's in L's shape (U-31) |
| `offset`, with a total | GP's page | GG's `OffsetPage` | composed from SL and FG (U-3) |
| `offset`, no total | GP's `OffsetPageCDN` | GG's `OffsetPageCDN` | SL's |
| `offset`, start field | LP's; with no total, composed (U-47) | composed (U-32) | FG's |
| `fake_page` | L's; an array body through `build` (GP) | OG's `Page` | FG's `SinglePage`, L's `has_next_page` check |
| field read from a header | TP's `build`; boolean (U-23) | `GetNextPage` reads the response; an integer header (U-33) | same |
| nested field | holders as CP and GP (alias U-48) | holders as GG; a generic holder (U-45) | holders as K and CG |
| `continue_on_empty_items` | TP's and MP's override (key U-24) | MG's form (key U-34) | TG's form (key U-34) |
| with a `has_next_page` stop | composed (U-49) | composed (U-49) | composed (U-49) |
| `max_per_page`, `description`, other purposes | plain field (U-26); `description` unwritten (U-27) | an unread plain field (task 1378) | an unread plain field |
| paged POST | `method="post"` | cursor by body or query, `page_number` (U-37) | query beside a body or none (U-36) |

Still refused, by a named row: a body offset (Python `paginationOffsetInBody`, Go the location row), a nested request
or header field in the holder, and F13's I1 (`continue_on_empty_items` with no stop field).

**Recorded divergences (two scenarios, none a `notWritten`)**
- `f13-acceptance-3` (Python and Go): both lay the `rel="next"` URL's query over the call's, so the second request
  keeps `limit=2` beside `page=2` (Go as SG's field form, SG `pagination.go:56-65@16d4fcb9`; Python as the base client,
  A `_base_client.py:200-216@40155da`). Pinned.
- `f13-cursor-url-query-authoritative` (Python): the call's `limit=10` is not dropped, so the request is
  `limit=5&cursor=c2`, the call's keys first. Go passes it, since each key the URL names replaces the request's.

**TypeScript's next-URL read is done.** TypeScript's `readNextLink` was brought to Go's `Link` parse in `e4d88b3`
(`fix(go): pagination tail review r1 findings, and TypeScript's Link parse`): links split only outside `<...>`, the
target only inside them, the first link whose `rel` holds the token `next` wins. The follow-up is closed.

**Numbered 2026-12-24.** U-38 to U-49 were added to the register from the 1420, 1424, 1425, 1389, 1382, 1385, 1387 and
1388 notes; each sits beside its UNCONFIRMED mark in the writers and on [F23 notes](f23-go-notes.md).

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 1 open entry in the F13 page's front matter that named `phase 3` now name `phase 4`. No criterion changed.

**Update, 2026-12-26 (M10, R-G): Go pages a `cursor_id` list back.** A list called with the scheme's previous
parameter (`ending_before`) used to send `starting_after` on a clone that still carried `ending_before`, which asks for
a wrong second page. Both Go surfaces now send the first item's id as `ending_before` and never `starting_after`, as
contract 2 says and as TypeScript and Python do. This departs from PG-2, option (a), for `cursor_id`: no Go pin pages
back. A scheme with no previous parameter is written as before. `f13-backward` passes on every target without a
divergence, and `f13-backward-three-pages` was added. Go v1 still never sends a `cursor` scheme's previous cursor (PG-2).
