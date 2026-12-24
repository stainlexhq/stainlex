---
title: Reference SDKs (v4) — pagination
sources:
  - https://github.com/cjavdev/spotted-py
  - https://github.com/cjavdev/spotted-go
  - https://github.com/Metronome-Industries/metronome-python
  - https://github.com/Metronome-Industries/metronome-go
  - https://github.com/Modern-Treasury/modern-treasury-python
  - https://github.com/Modern-Treasury/modern-treasury-go
  - https://github.com/run-llama/llama-parse-py
  - https://github.com/zeroentropy-ai/zeroentropy-python
  - https://github.com/kernel/kernel-go-sdk
  - https://github.com/team-telnyx/telnyx-go
  - https://github.com/langchain-ai/langsmith-go
  - https://github.com/Finch-API/finch-api-go
  - https://github.com/dodopayments/dodopayments-go
  - https://github.com/openai/openai-go
  - https://github.com/cloudflare/cloudflare-python
  - https://github.com/cloudflare/cloudflare-go
retrieved: 2026-12-23
---

# Reference SDKs (v4) — pagination

This page adds the pins of M18 task 1380: published Stainless SDKs that show how Stainless writes each pagination
kind and option of [F13](../02-spec/f13-pagination.md) in **Python** and **Go**, for the maintainer's 2026-12-23
ruling that every kind the config accepts is written by Python and Go (Go on both surfaces) by the end of M18.
[v3](reference-sdks-v3.md) is unchanged and still holds; this page only adds. The tasks built on it are
[M18 tasks 4](../07-implementation/phase-3/m18-python-go-gaps-plan-tasks-4-v1.md).

**Sources.** Pinned, read-only reads (D97) on 2026-12-23: GitHub code search and the REST API to find candidates,
then `pnpm reference:fetch` to pin each by commit SHA into the git-ignored `test/reference/.cache/`. Nothing
downloaded was executed. Every line cited below was read in that cache at the pinned commit, and every cited file
carries the Stainless generated-file banner on line 1 (D103 item 2). The pins are **surface evidence only**: no
Stainless config is paired with any of them, so which config purpose produced a field is read from F13's purposes
and the field's use, not seen (the same caveat as v3).

## 1. The pins

Each pin holds only its pagination file, `.stats.yml`, and for Go `go.mod`. CP and CG are v3's pins at the same
commit, widened by one `include` each (their pagination file) and re-pinned by the fetcher.

| Key | Fixture (`test/reference/`) | Repository | Commit | Language, surface |
|---|---|---|---|---|
| **SP** | `spotted-py-b51a3cc6` | cjavdev/spotted-py | `b51a3cc69cce9cd49733489a9ca4850421f3f9da` | Python |
| **SG** | `spotted-go-16d4fcb9` | cjavdev/spotted-go | `16d4fcb9f330d6c87ccd8503554dba8c8429be3a` | Go v2 |
| **MP** | `metronome-python-baf83a03` | Metronome-Industries/metronome-python | `baf83a03a78f3b6bc66f26233c0ea7bb9b6fecfd` | Python |
| **MG** | `metronome-go-92cc7230` | Metronome-Industries/metronome-go | `92cc7230c90de7d7d02ac5cceb47d57fe7cad59a` | Go v2 |
| **TP** | `modern-treasury-python-2ea32535` | Modern-Treasury/modern-treasury-python | `2ea32535536ea5c89a7d76c5da399e98cb8d0012` | Python |
| **TG** | `modern-treasury-go-d2cad611` | Modern-Treasury/modern-treasury-go | `d2cad611971b29e557488b8423bf8a52535bdde0` | Go v1 |
| **LP** | `llama-parse-py-a1c45653` | run-llama/llama-parse-py | `a1c4565313352ead2f4b90148ebe6ba7d291047f` | Python |
| **ZP** | `zeroentropy-python-af5259da` | zeroentropy-ai/zeroentropy-python | `af5259da1e25304a9307146f2a03ba0d8eac442d` | Python |
| **RG** | `kernel-go-sdk-766e3fdc` | kernel/kernel-go-sdk | `766e3fdcc263dfa5d50e65b715cec65e3503cf5c` | Go v2 |
| **XG** | `telnyx-go-f400f98a` | team-telnyx/telnyx-go | `f400f98ae6e4b0c18e72bec7491ed6315c388166` | Go v2 |
| **SL** | `langsmith-go-ae48daa2` | langchain-ai/langsmith-go | `ae48daa2b7702aace1bad4f03aa471b3a7e1600e` | Go v1 |
| **FG** | `finch-api-go-088c68e8` | Finch-API/finch-api-go | `088c68e8b0320ff957a7aaa516abf92248f30a8c` | Go v1 |
| **DG** | `dodopayments-go-9734396e` | dodopayments/dodopayments-go | `9734396e3803e7d6161c8a992f6aac21e70f84cc` | Go v1 |
| **OG** | `openai-go-a157b3db` | openai/openai-go | `a157b3db5dd5e5bbeb66081e0a2a8ce7b320aad5` (tag `v2.7.1`) | Go v2 |
| **CP** | `cloudflare-python-528eb8e8` (widened) | cloudflare/cloudflare-python | `528eb8e8d494640dceac0db648bb23a0407808fc` | Python |
| **CG** | `cloudflare-go-08b721e2` (widened) | cloudflare/cloudflare-go | `08b721e253f34fed956bfad978b71f0eed919377` | Go v1 |

v3's GP (`gcore-python-a64efa11`) and GG (`gcore-go-b5bb6af9`) are read again here at their pinned lines; their
pagination files were already pinned.

**Two provenance notes** (the maintainer's ruling is asked for both in tasks 4, open decisions).
- **OG** is openai-go's `v2.7.1` release (2025-09-29, a `stainless-app[bot]` commit, `client.go` and
  `pagination.go` bannered). [Go output observed v1-3](go-output-observed-v1-3.md) rejected openai-go at the
  untagged `e75e3aa` (2026-08-11) because its tree had already moved to another generator; `v2.7.1` is a release from
  before that switch, which the M4 rule admits.
- **RG**'s `pagination.go` is bannered, but its `OffsetPagination` carries hand-written comments ("the old code added
  …", `:160`), so the file was edited after generation. Only its `PageTokenPagination` (`:22-60`) is cited, and only
  as corroboration of TG and TP.

## 2. The evidence per kind and option

"Seen" means the form is in a pinned, bannered file. "Composed" means each line is seen in the same language and
surface but not together in one page. "UNCONFIRMED" means no Python or Go pin shows it; the TypeScript writer
(`packages/targets/typescript/src/services/page-navigation.service.ts`, `page-field.service.ts`) is the in-repo
analogue, which is not evidence for Python or Go.

### 2.1 Python

| Kind / option | Status | Pin, file:line | The form |
|---|---|---|---|
| `cursor_url` from a field | **seen** | SP `src/spotted/pagination.py:15-32` (async `:35-52`) | `class SyncCursorURLPage`: `next: Optional[str] = None`, `items: List[_T]`; `next_page_info`: `url = self.next`; `None` when `url is None`, else `PageInfo(url=httpx.URL(url))` |
| `cursor_url` from a `Link` header | UNCONFIRMED | none (searched `headers.get("link")` in `pagination.py`: no Stainless hit) | TS reads `rel="next"` (`page-field.service.ts:171-186`) |
| `page_number` with no page fields | **seen** | GP `src/gcore/pagination.py:315-329`; CP `src/cloudflare/pagination.py:51-69` | `last_page = cast("int \| None", self._options.params.get("page")) or 1`; `PageInfo(params={"page": last_page + 1})`; stops only on an empty page |
| `page_number` with a current page field and an optional total | **seen** | LP `src/llama_cloud/pagination.py:212-234` | `current_page = self.page` (`1` when `None`); `if total_pages is not None and current_page >= total_pages: return None`; `PageInfo(params={"page": current_page + 1})` |
| `page_number` with the request page and a total (no current page field) | composed | GP `:327` (request page) + LP `:231` (total stop) | the request's page read as GP does, the total stop as LP does |
| `offset` with no total | **seen** | GP `src/gcore/pagination.py:435-463` | `offset = self._options.params.get("offset") or 0`, a non-int raises `ValueError`; `PageInfo(params={"offset": offset + len(items)})` with no stop but the empty page |
| `offset` with `offset_count_start_field` | **seen** | LP `src/llama_cloud/pagination.py:26-55` | `offset = self.offset` (a response field; `None` → no next page), `current_count = offset + length`, then the total stop |
| a field nested in another (`items`, cursor or total) | **seen** | CP `:41-69` (items in `result.items`), `:135-163` (cursor in `result_info.cursor`); GP `:497-531` (total in `meta.count`) | one helper model per holder (`class V4PagePaginationResult(GenericModel, Generic[_T])`, `class CursorPaginationResultInfo(BaseModel)`, `class OffsetPageCDNLogsMeta(BaseModel)`), the page field `Optional[<Holder>] = None`, read through `if self.result_info is not None: if self.result_info.cursor is not None:` |
| a top-level-array response (`is_top_level_array`) | **seen** | GP `:400-406`, `:457-463`; TP `src/modern_treasury/pagination.py:43-52` | `@classmethod def build(cls, *, response, data)`: `cls.construct(None, **{**(data if is_mapping(data) else {"items": data})})` |
| a field read from a header (`from_header`) | **seen** | TP `:19-52` | the same `build`, adding `"after_cursor": response.headers.get("X-After-Cursor")` and `"per_page": maybe_coerce_integer(response.headers.get("X-Per-Page"))`; the page field is `Optional[str] = None` |
| `continue_on_empty_items` | **seen** (form); its config key UNCONFIRMED | MP `src/metronome/pagination.py:35-37`, `:87-89`; TP `:31-33` | `@override def has_next_page(self) -> bool: return self.next_page_info() is not None`, which drops the base class's empty-page stop; no config pairs it with the key |
| a cursor sent in the body (`param_location: body`) | **seen** (today written UNCONFIRMED) | MP `:74-97`; LP `:302-319`; ZP `src/zeroentropy/pagination.py:18-39` (a `cursor_id` page) | `PageInfo(json={"next_page": next_page})`; ZP: `PageInfo(json={"path_gt": item.path})` |
| a previous cursor sent in the body | UNCONFIRMED | none | — |
| a scheme `description` | UNCONFIRMED | none: no pinned page class has a docstring of its own (MP's field docstrings, `:24, 26`, are the fields' descriptions) | — |
| `max_per_page` as a response field | UNCONFIRMED (its effect, F13) | TP `:21` holds `per_page` read from a header, purpose unknown | a plain field |

### 2.2 Go v2 (`packages/param`, `respjson`)

| Kind / option | Status | Pin, file:line | The form |
|---|---|---|---|
| `cursor` with no `has_next_page` | **seen** | GG `packages/pagination/pagination.go:24-77`; MG `:21-52` | `next := r.Next; if len(next) == 0 { return nil, nil }`; `cfg.Apply(option.WithQuery("next", next))` |
| `cursor` with a nested cursor field | **seen** | XG `:991-1023` | `next := r.Meta.Cursor` |
| `cursor_id` | **seen** | OG `:119-157` | `CursorPage[T]{ Data []T; HasMore bool }`; `if r.JSON.HasMore.Valid() && r.HasMore == false { return nil, nil }`; `value := reflect.ValueOf(items[len(items)-1]); field := value.FieldByName("ID")`; `option.WithQuery("after", field.Interface().(string))` |
| backward paging (`previous_cursor_id_param`, `previous_cursor_param`) | **seen by absence** | OG `:119-157`, SL `:1123-1162` (v1) | Go pages forward only: no pin's `GetNextPage` reads a previous parameter; SL declares the `PreviousCursor string` field and never sends it |
| `cursor_url` from a field | **seen** | SG `:22-75` | `rawURL := r.Next` (`nil` when empty); `parsedURL, err := url.Parse(rawURL)`; each query pair applied `option.WithQuery(key, values[0])` on a clone of the request, so the original path is kept |
| `cursor_url` from a `Link` header | UNCONFIRMED | none | — |
| `page_number` with no page fields | **seen** | GG `:560-604`, `:756-800` | `currentPage, err := strconv.ParseInt(u.Query().Get("page"), 10, 64)` (`1` on error); `query.Set("page", fmt.Sprintf("%d", currentPage+1))`; `cfg.Request.URL.RawQuery = query.Encode()` |
| `page_number` with a current page and a total field | **seen** | XG `:43-77` | `currentPage := r.Meta.PageNumber`; `if r.Meta.TotalPages > 0 && currentPage >= r.Meta.TotalPages { return nil, nil }` |
| `page_number` with the request page and a total | **seen** | XG `:387-425` | the request's page as GG, then `if r.TotalRecords > 0 && currentPage >= r.TotalRecords { return nil, nil }` |
| `fake_page` | **seen** | OG `:22-60` | `Page[T]{ Data []T; Object string }`; `GetNextPage`: `nil` on an empty page, then `cfg := (*requestconfig.RequestConfig)(nil); if cfg == nil { return nil, nil }` |
| `offset` with no total | **seen** | GG `:854-900` | the 1336 offset lines with `if length > 0 && next != 0` in place of the total |
| `offset` with a nested total | **seen** | GG `:961-1015` | `type OffsetPageCDNLogsMeta struct { Count int64 }`; `if next < r.Meta.Count && next != 0` |
| `offset` with `offset_count_start_field` | UNCONFIRMED (v1 only: FG) | none on v2 | — |
| a top-level-array response | **seen** | GG `:756-757`, `:854-855`; RG `:22-23`; XG `:152-153` | `Items []T \`json:",inline"\`` |
| a field read from a header | **seen** (corroboration only) | RG `:44` | `next := r.res.Header.Get("X-Next-Page-Token")` |
| `continue_on_empty_items` | **seen** (form); its config key UNCONFIRMED | MG `:46-52`, `:91-115` | `GetNextPage` has no empty-page check; the auto-pager's `Next` loops `for len(r.page.Data) == 0 { r.page, r.err = r.page.GetNextPage() … }` |
| a cursor sent in the body | **conflict** | MG `:130-161` | MG's `BodyCursorPage` sends `option.WithQuery("next_page", next)` while its Python twin sends `PageInfo(json=…)` (MP `:97`); SL (v1) sends `option.WithJSONSet` |

### 2.3 Go v1 (`internal/param`, `apijson.Field`)

| Kind / option | Status | Pin, file:line | The form |
|---|---|---|---|
| `cursor` with `has_next_page` | composed | L (v1, `lithic-go-0.116.0`) `packages/pagination/pagination.go:46` + K (v1, `knock-go-1.5.0`) `:255-289` | L's v1 check `if !r.JSON.HasMore.IsMissing() && r.HasMore == false { return nil, nil }` before K's next-cursor lines |
| `cursor` with a field nested beside others | **seen** | CG `packages/pagination/pagination.go:312-369`; SL `:707-744` | `next := r.ResultInfo.Cursor` (the holder struct also has `Count`, `PerPage`); SL `next := r.Cursors.Next` |
| a previous cursor field | **seen** (forward only) | SL `:1123-1162` | `PreviousCursor string \`json:"previous_cursor"\`` declared; `GetNextPage` sends only the next cursor |
| a cursor sent in the body | **seen** | SL `:739-744`, `:843-848` | `err = cfg.Apply(option.WithJSONSet("cursor", next))` |
| `cursor_url` | UNCONFIRMED | none (searched `CursorURLPage`, `parsedURL.Query()` in `pagination.go`: SG only) | SG's v2 lines in the v1 page shape |
| `page_number` with no page fields | **seen** | DG `:16-54`; CG `:61-110` (items nested in `result.items`) | as GG v2 (`query.Set("page_number", …)`; CG `Get("page")`) |
| `page_number` with a current page or a total | UNCONFIRMED | none | XG's v2 lines in the v1 page shape |
| `fake_page` | **seen** | FG `:15-50`; CG `:1045-1080`; L `:123-160` | `SinglePage[T]{ Items []T }` (FG, CG) or with `HasMore bool \`api:"required"\`` (L); `cfg := (*requestconfig.RequestConfig)(nil); if cfg == nil { return nil, nil }` |
| `offset` with no total | **seen** | SL `:14-60` | the request's offset plus the items, `if length > 0 && next != 0` |
| `offset` with a start field and a nested total | **seen** | FG `:211-255` | `offset := r.Paging.Offset; next := offset + length; if next < r.Paging.Count && next != 0` |
| `offset` with a total (task 1336's v1 form, U-3) | composed (now) | SL `:44-52` (request offset) + FG `:248` (total stop) | upgrades U-3's v1 row from UNCONFIRMED to composed |
| a top-level-array response | **seen** | TG `:13-14`; SL `:14-15` | `Items []T \`json:"-,inline"\`` |
| a field read from a header | **seen** | TG `:38-44` | `next := r.res.Header.Get("X-After-Cursor")` |
| `continue_on_empty_items` | **seen** (form); its config key UNCONFIRMED | TG `:38-44`, `:82-102` | no empty-page check in `GetNextPage`; the auto-pager loops over empty pages as MG |

## 3. What this changes

- Every kind now has a Python and a Go v2 page in a pin; Go v1 lacks only `cursor_url` and `page_number` with page
  fields. The options lacking any pin are a `Link`-header next URL (both languages), a previous cursor in the body
  and a scheme `description` (Python), and an offset start field on Go v2.
- `continue_on_empty_items` has one consistent form in four SDKs in both languages, but no paired config, so which
  key produced it stays UNCONFIRMED. The form never stops an `offset` or `page_number` page with no stop field, so
  F13's I1 refusal of that combination stays.
- Python's body cursor (`PageInfo(json=…)`, written since task 412 as UNCONFIRMED) is now seen (MP, LP, ZP).
- Go v2's body cursor is contradicted: MG writes a query parameter where SL (v1) and every Python twin write the body.

## 4. The searches

GitHub code search, 2026-12-23. A hit counts only with the banner on the file (D103 item 2); code search indexes the
default branch only.

| Looking for | Searches | Result |
|---|---|---|
| Python `cursor_url` | `PageInfo(url=` in `pagination.py` | spotted-py, udl-python-sdk (a hand-written `SyncKafkaOffsetPage` with its own docstrings: not used), docugami-python (an older banner: not used) |
| Python body cursor, `has_next_page` overrides | `PageInfo(json=`, `def has_next_page` in `pagination.py` | metronome, llama-parse, zeroentropy; modern-treasury, kernel, cartesia, writer, letta |
| Go forms | `GetNextPage` in `pagination.go`, then `WithJSONSet`, `FieldByName`, `url.Parse`, `actually paginated`, `CursorURLPage` | 13 Stainless Go SDKs read for their page kinds; langsmith-go is the only `WithJSONSet`; spotted-go the only `CursorURLPage`; the only v2 single page outside openai-go's later tree is OG |
| `Link` header | `headers.get("link")` in `pagination.py`; `Header.Get` in `pagination.go` | no Stainless hit for `Link` |
| A paired config | `continue_on_empty_items` anywhere | none outside stainlex's own repository |
