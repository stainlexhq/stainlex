---
title: M18 Python and Go gaps design appendix (v1) — other findings, the UNCONFIRMED register, the claim check
version: 1
status: draft 2026-12-15, pending the maintainer's decisions (design §0)
milestone: M18
---

# M18 Python and Go gaps design appendix

The overflow of the [M18 design](m18-python-go-gaps-design-v1.md): the evaluation's findings outside SDK generation,
kept so nothing is lost (§A); every UNCONFIRMED item with the task that settles it (§B); and each claim of the issue
list checked against its transcript (§C). SG, MG and SC are the evaluation's `sdk-generation`, `migration` and
`spec-change` transcript folders.

---

## A. Other findings, not planned in M18

Each is placed with the feature that owns it, for that feature's next milestone or a fix branch.

| Finding | Evidence | Root cause, where known | Belongs to |
|---|---|---|---|
| `migrate`: `Config/NotYetHonoured` findings carry no Fix | MG `02-migrate.txt` | — | [F46](../../02-spec/f46-stainless-migration.md) |
| `migrate`: ~25 free-form map keys reported "undocumented" | MG `02-migrate.txt` rows 146, 169, 175–200 | `isUndocumented` runs before the nearest-owner fallback (`packages/migrate/src/services/migration-classification.service.ts:180-188`, docstring `:63-68`) | F46 |
| `migrate`: summary says 3 not-yet-honoured, findings list 4 | MG `02-migrate.txt` | `classifyKey` returns `renamed` first (`migration-classification.service.ts:73-82`) | F46 |
| `adopt --rollback` rejects `--frozen-at`, which the help calls required | MG `10-adopt-rollback.txt`, exit=2 | `adopt-command.service.ts:58` vs `assertNoFreshFlags` `:145-163` | F46 |
| `release status` reports one missing key per run | SC `24`, `26`, `27` | each validator throws on the first key (`packages/release/src/services/release-config.service.ts:360-381`) | [F38](../../02-spec/f38-versioning-and-release.md) |
| `release` setup is undocumented; `init` writes none of it | spec-change FINDINGS bug 5 | — | F38, [F42](../../02-spec/f42-stainlex-cli.md) docs |
| `production_repo` gives "base holds no SDK entry" | SC `30-release-status-production-repo.txt` | the surface is read at the archive root, no package subpath (`release-break-detection.service.ts:99-103`; `typescript.surface-reader.ts:399`); the repo used is UNVERIFIED | F38, [F41](../../02-spec/f41-breaking-change-detection.md) |
| `workspace init` writes no targets | SC `23-workspace-init-fresh.txt` | `--output-path` defaults to `[]` (`command-registration.service.ts:231-245`) | F42 (follows C7's `init --target`) |
| No docs page covers `diff`, `preview` or `release` | spec-change FINDINGS bug 8 | — | F42 docs |
| `diff` takes ~18 s; `--breaking` and `preview` 1–2 min | spec-change FINDINGS bug 9 | — | F41 |
| Watch modes re-print with no separator | spec-change FINDINGS | — | F42 |
| `lint --fix` applies few fixes; a typo'd key gets no "did you mean" | sdk-generation FINDINGS §1; spec-change bug 4 | two patches exist (`config-diagnostic.service.ts:235-247, 285-300`) | [F4](../../02-spec/f04-diagnostics.md), [F9](../../02-spec/f09-config-bootstrap.md) |
| `init` writes `paginated: true` with no scheme | SG `03-init-petstore.txt` | deliberate (`pagination-guess.service.ts:40-44`), so F13 raises a Warning | F9 (revisit with C11) |
| `init` makes credentials required (`ClientOpt/UnnecessarilyRequired`) | sdk-generation FINDINGS §6 | — | F9, [F11](../../02-spec/f11-authentication.md) |
| TypeScript README usage is empty without `readme.example_requests`; Pagination has no snippet | sdk-generation FINDINGS §2 | — | [F34](../../02-spec/f34-readme-and-repo-scaffolding.md), [F21](../../02-spec/f21-typescript.md) |
| TypeScript `uploads.ts` fails a consumer `--strict` source compile (BlobPart) | sdk-generation FINDINGS §2, UNVERIFIED against `dist` | — | F21 |
| "Config bindings that point at nothing are silent" | spec-change bug 3 | **Not reproduced:** 0.1.3 raises `Endpoint/NotFound` (`endpoint-accounting.service.ts:146-151`); transcript 42 has no `$ cmd` line | none (evaluator error) |
| Nine targets have no writer | sdk-generation FINDINGS | — | phases 4–5 ([roadmap](../../05-roadmap/build-order.md)) |
| Studio, LSP, MCP server not built | EVALUATION §1 | — | phase 3 M9–M11 |
| Monitor: deploy comment, Slack failure trace, self-stop alert, importer drops, Windows URL lookup | EVALUATION §3 item 9 | — | [F48](../../02-spec/f48-stainlex-monitor.md); M17 covers the trace, the heartbeat and the importer markers |
| Language breadth, Terraform, CLI and MCP generation, hosted/SLA, docs generation | competitors FINDINGS §5 | — | roadmap phases 3–5 |

## B. UNCONFIRMED register

| # | Item | Why | Settled by |
|---|---|---|---|
| U-1 | Python non-string path parameter form and guard | no pin | 1310, then 1320 |
| U-2 | Go non-string path argument format (`%v`) | no pin | 1310, then 1330 |
| U-3 | Python and Go offset page classes | TypeScript evidence only (B) | 1310, then 1326, 1336 |
| U-4 | `PropertyInfo(alias=…, format=…)` together | parts only | 1310, then 1322 |
| U-5 | Python name-clash rename | no pin | 1310, then 1323 (H-15) |
| U-6 | `shared_params` layout | Castiron lead only (P) | 1310, then 1327 |
| U-7 | Go array whole body | model root-marshal only | 1310, then 1334 |
| U-8 | Go top-level map response | map field only | 1310, then 1332 |
| U-9 | Go v1 raw body with query | v2 evidence only (Y) | 1310, then 1335 |
| U-10 | why v2 refuses the optional `api_key` header | not traced | 1331 |
| U-11 | causes of G10's v2 rows beyond `int32` | not traced | 1338 |
| U-12 | the G13 credentials refusal | traced 1341: correct config-gap refusal (`petstore_auth` unbound); message now names the scheme (F23 status) | 1341 |
| U-13 | the 2-versus-1 exit code for one blocked build (C8) | traced 1314: a blocked target with no `output_path` threw `missingOutputPath` (2); blocked targets need no path now (F42 note) | 1314 |
| U-14 | `Pet2`/`User2` from `init` | not reproduced | 1366 |
| U-15 | `_files.py` exclusion on Windows under mypy | not traced | 1353 |
| U-16 | `requirements-dev.lock` form Stainless writes | A and lumaai hold one; form not yet read | 1310, then 1353 |
| U-17 | per-parameter `explode` in Stainless | no source | 1364 |
| U-18 | Go `--breaking` behaviour | wired, never run on a Go project | 1360 |
| U-19 | TypeScript naming of an object in a map | P5 changes the shared IR | 1325 goldens |
| U-20 | whether Python and Go miss a cross-resource page-item import as TypeScript did (U4) | Python/Go output was never type-checked | 1350, 1351 on the Honcho fixture |
| U-21 | Python `cursor_url` read from a `Link` header (`rel="next"`) | no Python pin ([v4](../../03-stainless-reference/reference-sdks-v4.md) §2.1); TypeScript analogy (PG-1) | 1383 |
| U-22 | Python `page_number` with the request page and a total, no current page field | composed, GP `:327` + LP `:231` (v4 §2.1, PG-7) | 1384 |
| U-23 | Python header field coerced to a boolean | TP reads a string and an integer only (v4 §2.1) | 1386 |
| U-24 | the config key behind the `continue_on_empty_items` form, Python | form seen (MP, TP), no paired config (PG-3) | 1388 |
| U-25 | Python previous cursor sent in the body (`PageInfo(json=…)`) | no pin (v4 §2.1, PG-4) | 1388 |
| U-26 | Python `max_per_page` response field, a plain field | effect UNCONFIRMED in F13; TP `:21` purpose unknown (PG-6) | 1388 |
| U-27 | Python scheme `description` accepted and not written | no pinned page class has a docstring (PG-5) | 1388 |
| U-28 | Go `cursor_url` read from a `Link` header, both surfaces, parsed as TypeScript's `readNextLink` parses it (rulings R34, R43): the target only inside `<...>`, links split only outside the brackets, the first link whose `rel` holds `next` as a whole token of its space-separated list wins (RFC 8288 §3.3, case-insensitive, quotes optional: `rel="next"`, `rel=next` and `rel="prev next"` are next, `rel=nextfoo` is not), a value not in the `Link` form is the URL itself | no Go pin (v4 §2.2, §2.3; PG-1) | 1392 |
| U-29 | Go v1 `cursor_url` page | SG's v2 lines in the v1 shape (v4 §2.3, PG-7) | 1392 |
| U-30 | Go v1 `cursor` with `has_next_page` | composed, L `:46` + K `:255-289` (v4 §2.3, PG-7) | 1390 |
| U-31 | Go v1 `page_number` with a current page or a total field | XG's v2 lines in the v1 shape (v4 §2.3, PG-7) | 1393 |
| U-32 | Go v2 `offset` with `offset_count_start_field` | FG's v1 lines in the v2 shape (v4 §2.2, PG-7) | 1395 |
| U-33 | Go integer header field parsed with `strconv.ParseInt` | no pin reads an integer header (v4 §2.2, §2.3) | 1396 |
| U-34 | the config key behind the `continue_on_empty_items` form, Go | form seen (MG v2, TG v1), no paired config (PG-3) | 1398 |
| U-35 | Go v2 body cursor sent with `option.WithJSONSet` | MG sends the query; SL (v1) and the Python twins the body (v4 §2.2, PG-4) | 1398 |
| U-36 | Go v1 paged POST with its page parameters in the query (beside a JSON body or with none) | MG pages one on v2 (`v1contractproduct.go:86-101, 801-828@92cc7230`); SL pages a v1 POST by a body cursor only (`run.go:111-126@ae48daa2`) | 1379 |
| U-37 | Go v2 `page_number` page on a POST (the body re-sent with each page number) | MG's paged POST is a cursor page (`v1contractproduct.go:86-101@92cc7230`); no pinned `page_number` page (XG `pagination.go:43-77@f400f98a`) is shown paging a POST | 1379 |
| U-38 | Go v2 query fields beside a JSON body, an optional body field before a required query field | pinned for one required body field before an optional query field (OG `conversations/item.go:828-852@a157b3db`); the order for the other case is the struct's run order | 1420 |
| U-39 | Go v1 query fields beside a JSON body in one struct (`MarshalJSON`, then `URLQuery`, the argument `params`) | v2's form in v1's types; no v1 pin has both (L's query tag with L's JSON struct) | 1420 |
| U-40 | Go v2 path field beside query fields, in the query struct with its `URLQuery`, the argument `params` | H's path field composed with the query struct; CG shows the form on v1 only (`r2/bucketobject.go:377-395@08b721e2`) | 1424 |
| U-41 | Go v2 path field beside a multipart body, in the multipart struct, the argument `params` | H's path field composed with H's multipart struct (`build.go:245-295@8dd4897`); no pin has both | 1424 |
| U-42 | Go v2 path field alone on a GET, sent as `nil` with the argument `query` | H's DELETE rule composed with the header-alone GET name (A `betafile.go:90@80df704`) | 1424 |
| U-43 | Go list or map body with no `body_param_name`, held as one `Body` field and marshalled as the body (both surfaces; Honcho's non-positional form beside a path field) | no Go pin sends a map whole or names an unnamed body `Body` (R37); WG's list (`user.go:177-182@21c4647e`) is named by config | 1425 |
| U-44 | Go v1 params map of a declared model, `map[string]<Model>Param` | K's named map of params forms (`recipientpreference.go:34@4b86a0d`); v2's form is pinned (A `betamessage.go:4164@80df704`) | 1425 |
| U-45 | Go v2 generic page holder (a holder of the items is `<Page><Holder>[T any]`) | CG's v1 form ported (`pagination.go:17-36@08b721e2`); no v2 pin has a generic holder | 1389 |
| U-46 | Go `cursor_url` and `page_number` page stopping on a present, false `has_next_page` | A `:52@80df704` and L `:46@008aeaf` composed; no pin shows the stop on either kind | 1392, 1393 |
| U-47 | Python `offset` with `offset_count_start_field` and no total count field: the next offset is always requested | LP's start read (`pagination.py:26-55@a1c45653`) composed with GP's no-total rule (`:435-463@a64efa11`); LP's page has a total | 1385 |
| U-48 | Python page items and holder fields aliased as a model field is (`FieldInfo(alias=...)`, `build` keyed by wire name) | no pinned page aliases a field; by analogy with a model field (O `types/vehicles_for_agency_list_response.py:51@b90fe1f`) | 1387, 1388 |
| U-49 | `continue_on_empty_items` together with a `has_next_page` stop (Python: the field's False stop, then `next_page_info() is not None`; Go: the stop opens the body, then pages past empty pages) | no pin has both (MP, TP, MG, TG have no `has_next_page`); TypeScript's order (R39) | 1388, 1398 |
| U-50 | Go page item from an `allOf` object no model declares (Spotify `artists.albums.list`), written as the method's own `<Prefix><Method>Response` and paged as `pagination.<Page>[<Prefix><Method>Response]` (both surfaces) | a `$ref` item no model declares is pinned (L `externalbankaccount.go:76,926@008aeaf`; A `betaskill.go:76,215@80df704`); the SDK model merges the `allOf` into the same object, so the composition is matched by the same rule | 1434 |
| U-51 | Python scalar header parameter: an optional string header is a keyword argument `name: str \| Omit = omit` merged into `extra_headers` as `**strip_not_given({"<header>": name})` ahead of the caller's headers, named as the header when that is a Python identifier; a required, nullable, renamed or non-string one stays refused | no pinned Python SDK sends a scalar header (A, I, O, H, L, lithic; `python-output-observed-v1-5.md` §2); A's list merge composed with the value itself (A `resources/models.py:76-79@40155da`) | 1432 |
| U-52 | Python raw binary body beside query parameters: the positional `FileContent` body sent as `content=read_file_content(body)` with the query fields as `query=maybe_transform({...}, <Params>)` in `make_request_options` | no pinned Python SDK sends a raw `content=` body at all (A, I, O, H, L, lithic); the raw form already written (`UploadBodyService`) composed with O's query form (O `resources/arrival_and_departure.py:78-97@b90fe1f`) | 1433 |
| U-53 | Python array body sent whole with no path or header field beside it (kept positional by the SDK model, T40-c): a keyword argument named by `body_param_name` (`users: Iterable[UserParam] \| Omit = omit` when the body is optional) sent as `body=maybe_transform(users, Iterable[UserParam])`, with no params module | no pinned Python SDK has one; H's keyword whole-body form (H `resources/workspaces/sessions/peers.py:112-153@9be4f05`, task 1324) without its path field | 1435 |
| U-54 | TypeScript `$shared` model named like a written resource class (Petstore `Order` beside `store.order`, which `init` writes since task 1366): every file names it `Shared.<name>` through `import * as Shared from '<path>/shared'` (the shared file imports itself), not by a named import, which conflicts with the class (TS2440), and so do its `type: alias` models and its nested names (`Shared.Order.Meta`); a shared model named like no class keeps its named import; while one is written so, a resource class or model named `Shared` is refused (`clientMemberCollision`), as `Errors` is | no pin has a shared model named like a resource class (chunkify-typescript-79c40f39, finch-api-node-12469f56, grid-js-sdk-417cbde7, hypeman-ts-22f83f9d: `src/resources/shared.ts` against their resource classes); Stainless names every shared model through `Shared` (grid-js-sdk-417cbde7 `src/resources/beneficial-owners.ts:4,44`, `src/resources/shared.ts:3`; hypeman-ts-22f83f9d `src/resources/instances/instances.ts:4`) | gate 1373 B |

## C. The claim check

Each issue-list claim against its transcript, by the M18 research (2026-12-15). VERIFIED: a verbatim line and exit
code found; PARTLY: true with a correction; NOT FOUND: no transcript holds it.

| Item | Verdict | Correction or note |
|---|---|---|
| P1, P6, P7, G1–G8 | VERIFIED | SG `08`/`09`: 8 Python and 15 Go errors; G8 in SG `16-lint-spotify-tuned.txt` |
| P2, P4, P5 | PARTLY | MG `12-build-python.txt` holds the error headers with locations only; the quoted reason texts are from the code, not a transcript |
| P8 | PARTLY | in SG `06-lint-petstore-tuned.txt` (lint), on four items: `pets.create`, `pets.update`, `Category`, `Tag` |
| P3, B3, B8, C2, C6 | VERIFIED | C2: Spotify runs print 114–129 diagnostics |
| U1 | PARTLY | MG `06`–`08` show "its output was too long"; the 26.8k count and `dist/stainlex.mjs:140714` are not in a transcript; MG `05`, `09` fail earlier with `Adoption/NotStainlessLayout` |
| U2 / B6 | VERIFIED, root cause revised | SC `10a-diff-breaking-noop.txt` exit=1; the same `contextmanager` is in A, I and H; 1.1.399 passes (design §3.2) |
| U3 / C4 | VERIFIED | MG `21-conformance-python-go.txt`, exit=3 |
| U4 | VERIFIED | MG `13-build-typescript-full.txt`: six TS2552 errors |
| U5 / C1 | VERIFIED | the 18-error TypeScript refusal is SG `15-init-spotify.txt`, not `16`/`17` |
| B1 | PARTLY | SG `24` `go build` shows exit=0; the `go.sum` message is only in FINDINGS; the code confirms no `go.sum` is written |
| B2 | NOT FOUND in a transcript | reproduced by the M18 research: 32 diff lines, all a trailing `//` (design §3.6) |
| B4 | VERIFIED, cause revised | SG `29`: 5 errors, one of them `_typing.py:26`, which the list omits; reproduces on Stainless's I (design 3 §9.4) |
| B5 | PARTLY | the second error is "Type of `__init__` is unknown" from the same import |
| B7 | PARTLY | 11 failures, not "5+" |
| C3 | not testable | a docs claim |
| C5 | NOT FOUND in the quoted form | SC `10g-diff-breaking.txt` and `10i2-…` hold the rows; the M18 research traced them (design 3 §10.2) |
| C7 | PARTLY | MG `11-build-python-default.txt` shows the missing `output_path`; init's TypeScript-only list is confirmed in code (`init-targets.constant.ts:19`) |
| Honcho count | corrected | 10 `NotYetWritten` lines (8 methods, `DeriverStatus`, `pagination[0]`), not 9 |
