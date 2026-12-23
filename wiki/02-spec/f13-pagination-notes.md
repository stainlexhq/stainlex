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
is **UNCONFIRMED**, PG-3, U-24), after a `has_next_page` field that is `False` when there is one (**UNCONFIRMED**, as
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
