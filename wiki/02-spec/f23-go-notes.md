---
id: F23
title: Go target, dated update notes
status: notes
area: target
phase: 2
depends_on: [F23]
stainless_keys: []
---

# Go target: dated update notes (2026-12-06)

These notes continue the [F23 status page](f23-go-status.md), which is at its page budget.

## 2026-12-06: Go keeps a declared model's name, and leaves out one no method reaches (task 639 Go 4d)

- **Class-clash names.** The Go target writes a declared model under the name it had before the SDK model's class-clash
  rename (`IModelDefinition.nameBeforeClassRename`, `GoNamingService.toModelWithDeclaredClassNames`), as H's
  `SnapshotSchedule` and K's `ChannelData` are written beside their `…Service`. TypeScript keeps its rename (controller
  ruling; [Go output observed, part 23](../03-stainless-reference/go-output-observed-v1-23.md), section 1).
- **Unreached declared models (D113, UNCONFIRMED).** Go leaves out a declared model no method reaches unless
  `force_generation: true` keeps it (`IModelDefinition.isReachedByMethod`, `isWrittenModel`), as H leaves out
  `BuildPolicy` and `PortMapping`. TypeScript and Python still write every model (part 23, section 2).
- **Forced closure and conservative reach (fix round 2).** A model a `force_generation` model names is written with it,
  and a model a bound operation names anywhere in the spec (an error response, an unwrapped envelope) counts as reached.
- **anthropic-go's stream event models.** stainlex's derived anthropic config links no `stream_event_model`, so
  `MessageStreamEvent`, its member events and the deltas only they reach are left out, though anthropic-sdk-go writes
  them. Owner: phase 3, re-checked with D113 against the real config if it is ever published (D112).
- **hypeman-go 0.21.0** measures checks 1 / 2 / 3 at passed 0 / passed 0 / failed 1. Check 3's one row is the empty
  baseline recording, which D108 gives to phase 3.

**Acceptance 3, dated note (2026-12-06).** Acceptance 3 is closed under D108 and D113: hypeman-go, the migrated Go SDK
the parity check runs against, passes checks 1 and 2 with 0 differences, and its wire-equality part is phase 3's
(D108). The check-2 result rests on D113, an UNCONFIRMED one-pin rule that phase 3 re-checks against more Go pins.

## Update, 2026-12-06: the Go writer is shipped (task 520-G)

`GoWriter.releaseState` is `shipped`, so `stainlex build`, `lint`, `watch` and the action write an enabled `targets.go`
(before, only `stainlex conformance --target go` built it). `init` still writes TypeScript only; see the
[F9](f09-config-bootstrap.md) note of this date. The page's status is the controller's to move.

## Update, 2026-12-06: corrections after the M5b build (M5b task 471)

This collects what the build changed against the main page and the plan. The text above and on the
[main page](f23-go.md) is left as written; where a line there is out of date, this section says which.
- **Surface selection is a rule, and both surfaces are written.** The main page's "exact interaction is not documented;
  the mapping is inferred" is settled by task 444: `enable_v2: true` selects v2 and anything else selects v1, and
  `code_style` selects nothing (main page, "Written (M5b task 444)"). The line "the v1 surface until its writer lands" is
  out of date: v1 is written (tasks 453-455, 464-P above).
- **The 1.22 default holds.** The v2 default `go` directive stays `1.22`. Task 468 showed that v2 builds on Go 1.22.12 and
  that acceptance 1 gives the same counts there as on 1.27.3, so design decision 7's fallback was not needed.
  This supersedes "a run on a real Go 1.22 toolchain waits for task 465's toolchain seed" in the task 453 update. That
  Stainless has no documented default stays UNCONFIRMED.
- **`Retry-After` is uncapped, and that is a declared divergence.** H and O honour any value floored at 0; K caps it
  below one minute (main page, "Retry values"; `H requestconfig.go:273-326, :363-366@8dd4897`, `O :369-370@f279718`,
  `K :363@4b86a0d`). Task 462 pins it in `retries/f12-acceptance-3`: a `go` divergence under all four Go editions whose
  second 429 carries `retry-after: 61`, with a directed gap of 61 000 ms (band 60 975 to 61 250) and `timeoutMs`
  90 000 (`scenario-go-divergences.spec.ts`). The row is on [F20](f20-target-contract.md).
- **The 14 v2 divergences, by scenario** (each a `go` entry under all four editions, pinned in its scenario file under
  `packages/conformance/scenarios/`; sources are the file's own comments):
  1. `retries/f12-acceptance-3`: uncapped `Retry-After` (task 462; `H requestconfig.go:273-326, :363-366@8dd4897`).
  2. `escapeHatches/f18-acceptance-4`: no logger (task 462; F20).
  3. `escapeHatches/f18-log-query-api-key`: no logger (task 462; `O option/middleware.go:21@f279718`).
  4. `escapeHatches/f18-log-oauth-token-request`: no logger (task 462; `O option/middleware.go:21@f279718`).
  5. `escapeHatches/f18-acceptance-5-a`: `x-stainless-lang` is `go` (`H requestconfig.go:71@8dd4897`).
  6. `client/f10-acceptance-2`: `NewClient` validates nothing (`H client.go:34-61@8dd4897`).
  7. `client/f10-acceptance-4`: a base-URL variable becomes `WithBaseURL` (`H client.go:34-61@8dd4897`, `H option/requestoption.go:28-40`).
  8. `errors/f16-acceptance-1`: one `apierror.Error` type (`H apierror.go:17-37@8dd4897`).
  9. `errors/f16-acceptance-2`: the status error's message form (`H apierror.go:17-37@8dd4897`).
  10. `errors/f16-last-attempt`: the last attempt's one error type (`H apierror.go:17-37@8dd4897`).
  11. `errors/f16-message-forms`: the message with a JSON body (`H apierror.go:34-37@8dd4897`).
  12. `idempotency/f12-acceptance-5`: the retry key prefix `stainless-go-retry-` (`H requestconfig.go:71@8dd4897`; the prefix is UNCONFIRMED, F12).
  13. `streaming/f14-acceptance-2`: a stream error is a plain client error (`A packages/ssestream/ssestream.go:172-174@80df704`).
  14. `streaming/f14-acceptance-4`: `New` sends the body without `stream` (`A message.go:55-91@80df704`).
- **Go has no logger.** The observed output has no `logLevel` or `logger` option (observed absence), so the three F18
  logging scenarios (`f18-acceptance-4`, `f18-log-query-api-key`, `f18-log-oauth-token-request`) are `go` divergences
  under all four editions with `absent` log expectations only, and the conformance driver drops `log_level` (plan
  correction 6). The row is on [F20](f20-target-contract.md).
- **The `"window"` OS comparison stays as observed.** On Windows `X-Stainless-OS` is `Other:windows`, as in A, H and O
  (main page, task 445 update). Nothing here changes it.
- **The checklist targets are the pinned SDKs that build.** Acceptance 2 runs on hypeman-go (H) and anthropic-go (A) for
  v2 and OneBusAway (O) and knock (K) for v1, not lithic-go and openai-go, which pin no spec and config (task 469 above).
  Five of six items hold on H and O. `ListAutoPaging` is met through synthetic APIs in A's shape (`A model.go:89`) and
  K's (`K user.go:81`), not on a built pinned SDK: neither H nor O has a paged method.
  - **A** is refused at 39 shapes (at `ffb2ba51`) and is owned by phase 3 (D112, in the [phase 2 decision log](../06-decisions/decision-log-phase-2.md)).
  - **K** is not built, because no spec revision reproduces its `openapi_spec_hash`. Owner: phase 3, re-check on new evidence.
  - **The runtime packages' own `_test.go` files** (11 in H, 5 in O) are not written. Owner: phase 3.
- **The scenario count is 122 (2026-12-06, task 520-G).** `f19-query-and-body` joined on its fixture's refusal, so each
  surface now has 122 results: v2 44 pass, 14 divergence, 4 notApplicable, 60 notWritten; v1 31 pass, 11 divergence,
  4 notApplicable, 76 notWritten (the constants of `test/e2e/m5-go-conformance.e2e.spec.ts`). The task 464 table above
  (121 results, 30 pass) and the task 464-P line (75 notWritten) are as written at their dates.
- **The v1 floor is the evidence ceiling, not 87.** Plan correction 3 held 87 only once the controller confirmed it, and
  D105's task 464 amendment replaced it. On Go 1.27.3 acceptance 1 on v1 is 31 pass and 11 divergence (`pass +
  divergence` = 42); Go 1.22.12 gives the same counts (task 468).
- **Eight catalogued `Go/*` codes are not raised.** The Go writer raises `Go/NameNotAllowed` (a Note),
  `Go/ModulePathConflict` and `Go/ConflictingSurfaceOptions` and no other (as of `41a53f72`). Each of the eight stays in
  the catalogue, is catalogued with no trigger in phase 2, and has an owner of phase 3 or the feature that would raise it:
  - `Go/AddedParamsSuffix`: owner F23 (phase 3), with `remove_params_suffix` (task 460 above).
  - `Go/SchemaVariantTypeNotSupported`: owner F23 (phase 3); the catalogue names no variant type Go refuses (task 460 above).
  - `Go/DuplicateVariantNameForUnion`, `Go/SchemaVariantRequiresDiscriminator`, `Go/MultipleFormatsInUnion`,
    `Go/DuplicateVariantDeserializationConditions` and `Go/SchemaUnionDiscriminatorMissing`: owner F23 (phase 3), as the
    catalogue has it. No trigger is recorded for them.
  - `Go/SnippetNotValid`: owner F23 (phase 3), as the catalogue has it. No trigger is recorded.
  Raising any now would invent its trigger.
- **Design §5, where each Go item stands:**

  | Item | Now | Owner |
  |---|---|---|
  | Webhooks and WebSockets | 11 + 4 `notWritten` scenarios (task 463 above) | Phase 3 |
  | A client option's `default` or `server_variable`, `omit_stainless_headers` | Refused `Unsupported/NotYetWritten` (task 463 above) | Phase 3 |
  | v1 SSE and JSON Lines | Refused on v1; 14 scenarios `notWritten` (task 456 above) | Phase 3 |
  | `code_style: v2_migration` | Selects nothing, `Unsupported/NotYetWritten` (main page) | Phase 3 (design §5) |
  | The six `NotYetHonoured` options | `code_style`, `option_package_name`, `back_compat_options_field_name`, `nullable_map_items` re-owned (460-K above); the two spec extensions refused per the 460 rule | Phase 3, re-check on new evidence; F23 (M5) where a refusal names an M5 cause |
  | `escape_html_in_json` | Task 457's slot ([part 9](../03-stainless-reference/go-output-observed-v1-9.md)) | F23 (M5) |
  | NDJSON bodies, path-parameter escaping | No page here records a change; `path_param_encoding` reports once set off `true` (460 above) | Phase 3 (design §5) |
  | Digit-leading enum values | `Go/NameNotAllowed` Note and the shape refused (plan correction 5; 450-N, 460 above) | Phase 3 |
  | The 41 pagination, serialisation and uploads scenarios on v2 | `notWritten` (D105, task 463 above) | Phase 3 (D107) |

  v1 enum lists (task 457-E) and Go round 4d (D113, unreached declared models omitted, in the phase 2 decision log) are
  merged (`1ac6430b` and `4f41c32c`; updated 2026-12-08, as written they were in progress on other branches).

## Update, 2026-12-08: owners after the M7 close decisions

F23 is `built` by the user's decision of 2026-12-06 ([D116](../06-decisions/decision-log-phase-2-close.md), triage B-3). The 520-G items that had no owner:
- **`init` writes TypeScript only.** Go (and Python) stay off `initTargets` because the Petstore meets shapes no pinned
  SDK shows (15 Errors on v1, 21 on v2; [F9](f09-config-bootstrap.md) note of 2026-12-06). Those are writer gaps with no
  evidence, so under D116 the owner is **phase 3**, for F23 and F22 alike.
- **The F41 baseline compile check on Go is skipped** (`m6-f41-readers.e2e.spec.ts`, skip owner "Go module cache, M5b
  seed"). The Go seed (`tools/seed-go-modules.mjs`) does not hold the modules of `hypeman-go-0.21.0-source`, and CI does
  not set `STAINLEX_E2E_TOOLCHAINS=1`, so the case skips there too. Seeding them would need an online seed like D106's,
  which the user has not approved. Proposed owner: **phase 3**. This is the controller's to settle, not a user ruling.
- **`test/e2e/m4-go-skeleton.e2e.spec.ts`: keep (recommended; the controller's to settle).** It runs only
  `client/f10-acceptance-1` on both surfaces, which `m5-go-conformance.e2e.spec.ts` also runs (that spec fails on any
  failing scenario, and the row is not among its re-owned or phase 3 ids), so retiring it loses no coverage. It is kept
  because it is the cheap one-scenario smoke check that the
  [code conventions amendments](../07-implementation/conventions/code-conventions-amendments-v1.md) name as Go's one
  version in `pnpm check`, it mirrors `m4-python-skeleton`, and the ubuntu CI toolchain job lists it. Retiring it would
  mean editing that page and `.github/workflows/ci.yml` too.

## 2026-12-23: two parity cases wait on Go shapes (M18 task 1360)

`test/e2e/m18-breaking-parity.e2e.spec.ts` replays the product evaluation's spec-change cases in TypeScript, Python
and Go ([F41](f41-breaking-change-detection.md) note of this date). Two cases depart from the evaluation because Go
refuses their shape, and each is an `open_in_later_phase` row on [Go target](f23-go.md):
- **SC 10b2** binds an endpoint whose response is a top-level array of strings, which Go does not write yet; the spec
  returns an object holding the array instead. When Go writes the array, the case returns to the evaluation's form.
- **SC 10i3** makes a page's items a model that uses an unshared model, which Go refuses (`uses the model PetStatus,
  which is not shared yet`); the case runs without the go target. When Go writes it, the case runs with Go again.

## Update, 2026-12-23: a map response is a named map type (M18 task 1332, G6, U-8)

A method whose whole JSON response is a map (an object with only `additionalProperties`, its values a
primitive the surface writes untagged) now returns `res *<Prefix><Method>Response`, and its resource file
declares `type <Prefix><Method>Response map[string]<T>` where a method's own response struct goes, with no doc
comment: Petstore's `store.inventory` is `type StoreInventoryResponse map[string]int64` (WG `store.go:45, 52`
and EG `store/store.go:45, 52`, pinned in [reference SDKs v3](../03-stainless-reference/reference-sdks-v3.md)).
This follows the maintainer's ruling on task 1310 (U-8) over the design's `res *map[string]int64`. Seen on v1
only; the same form on v2 is **UNCONFIRMED** (no v2 pin answers with a top-level map). Map values that are
objects, nullable or of a tagged format, and a nullable map, stay refused (`its response`); on v2 an `int32`
value stays refused with the `int32` property rule (G10).

## Update, 2026-12-23: offset pagination (M18 task 1336, G8, U-3)

An `offset` scheme with the items, a total (`offset_total_count_field`) and an integer offset parameter
(`offset_count_param`), all top level, is written on both surfaces as `OffsetPage[T]` and `OffsetPageAutoPager[T]` in
`packages/pagination/pagination.go`, named from the config scheme like the other page kinds; its paged methods return
`*pagination.OffsetPage[T]` and have the usual `ListAutoPaging` twin.
- **v2 (seen):** gcore-go's `OffsetPage` (GG `packages/pagination/pagination.go:124-230@b5bb6af9`): the page struct
  with `respjson` metadata, `GetNextPage` (the request's offset plus the items received, sent as `offset` while below the
  total) and the auto-pager. A cache-gated spec compares the generated declarations with GG's.
- **v1 (UNCONFIRMED):** no pinned v1 Go SDK has an offset page (task 1310); v1 writes the same `GetNextPage` lines in
  L's v1 page shape (`apijson` metadata, `api:"required"` from the config).
- GG's `Count` carries `api:"required"`; the v2 page keeps A's untagged fields, since GG's config is not pinned
  (UNCONFIRMED).
- Spotify's `offset_page` (`test/fixtures/openapi/spotify/stainless.yml:16-24`) is no longer refused. Spotify still does
  not build Go without `--skip-unsupported`: v1 refuses `artists.albums.list` (its item is not a declared model) and v2
  refuses `albums.list` and `search.query` (responses), `search.query`'s `type` query parameter and the same page item,
  all G10 shapes (task 1338).

## Update, 2026-12-23: a nullable model body is spread (M18 task 1324 fix round 1)

A JSON body of `anyOf` or `oneOf` of one `$ref` to a declared model and `null` is spread into the params struct on both
surfaces, its optional fields optional, as Python and TypeScript spread it ([F19](f19-serialisation-and-presence.md)
update of the same date). v2 no longer holds it whole as one required `<Model>` field (`findWholeBodyModelName`), and
no longer refuses it; v1 spreads it as before. A model only such bodies name is not written. UNCONFIRMED: no Go pin shows
the form (`go-nullable-body.process.spec.ts`, gofmt-, vet- and test-clean on v1 and v2).

## Update, 2026-12-23: lists of inline objects in a v2 response (M18 task 1342)

v2 writes `[]<Owner><Singular>`, the item's inline types under the singular (`AlbumListResponseAlbumArtist`), as v2's
params lists (A `messagebatch.go:534@80df704`), **UNCONFIRMED** (ruling (a); openai-go is Castiron). Spotify: pagination only.

## Update, 2026-12-23: body cursors through a body-preserving clone (M18 task 1398, PG-4, U-35)

A forward-only `cursor` scheme sent in the body (`param_location: body`) is written on both surfaces, on a verb that
carries a body: POST (SL's), PUT or PATCH. On any other verb the `pageVerb` row refuses it on both surfaces, since a
GET or DELETE sends no body and would ask for the same page again (review r1 I-1, ruling R43): `GetNextPage` applies `option.WithJSONSet("<param>", next)` to the cloned
request, as SL does (`packages/pagination/pagination.go:739-744@ae48daa2`, v1; on v2 UNCONFIRMED). The generated
lines stay SL's.
- **Runtime change (ruling R33, UNCONFIRMED, departs from H).** H's `Clone` does not copy `Body`, and `Execute`
  attaches `Body` only when the request has none (H `internal/requestconfig/requestconfig.go:394, 575-599@8dd4897`), so
  SL's line is never sent with the pinned runtime. Stainlex's `Clone` now copies `Body`, and `WithJSONSet` and
  `WithJSONDel` drop the request's built body (`Body`, `GetBody`, `ContentLength`), so `Execute` attaches the edited
  body. A retry rereads it through `GetBody`, so every attempt sends the whole edited body. A request with no body edit
  is sent as before. Runtime tests (`option/requestoption_test.go`) cover pages 2 and 3, a retry and `WithJSONDel`.
- **Goldens:** `pagination-body-cursor@v1/@v2`. `f13-body-location` passes on v1 and v2 (its `notWritten`
  exceptions are removed); no Go `f13-*` scenario keeps a `notWritten` exception.

## Update, 2026-12-24: pagination tail review r1 (ruling R43)

- **Body cursor verbs.** Written only on POST, PUT and PATCH; any other verb is refused through the `pageVerb` row on
  both surfaces ("a body cursor on a verb other than POST, PUT or PATCH"). The SDK model already drops a GET's body,
  so a GET body cursor is never paged.
- **A body read once (UNCONFIRMED).** H's `Clone` returns nil when the body cannot be read again, and no pinned
  `GetNextPage` checks for nil (every pin applies an option to the clone or reads its request at once). The generated
  lines stay SL's; the runtime's `Clone` instead returns a configuration whose `Apply` and `Execute` return
  `requestconfig.ErrBodyNotReplayable`, so every page kind's auto-pager ends with that error rather than a panic.
  A `go test` in the written `pagination-body-cursor` SDK covers it on v1 and v2.
- **A next URL with no query (UNCONFIRMED).** A `cursor_url` next URL with no query pair (a cursor in its path) stops
  paging instead of sending the same request again; SG has no such stop.
- **`Link` parse.** TypeScript's `readNextLink` now parses as Go does (links split only outside `<...>`, the target
  only inside them, the first `rel=next` wins, a bare value is the URL), so the two targets match (U-28). `rel`
  is matched as a whole token of its space-separated list on both (RFC 8288 §3.3): `rel="prev next"` is next,
  `rel=nextfoo` is not.

## Update, 2026-12-24: page fields with no purpose (M18 task 1378)

- A response field with no purpose that is a plain string, integer or boolean (not nullable, not read from a header,
  not per item) is declared as a page field and never read, on both surfaces: v2 as OG's `Page` declares `Object`
  (OG `packages/pagination/pagination.go:22-34@a157b3db`), v1 as CG's `CursorPaginationResultInfo` declares `Count`
  and `PerPage` (CG `packages/pagination/pagination.go:312-327@08b721e2`), at the top level or in a holder. It is
  set aside before each kind's check (`isUnreadPageField`, `toLeafScheme`), so every kind admits it.
- A field with no purpose of another type (a `number`, a nullable one) is still refused: no pin shows one.
- Honcho's `page` scheme (`total` and `size`) is written, so its 7 `list`s no longer raise `paginationScheme` (v2)
  or `v1PaginationScheme` (v1); the 5 POST `list`s now raise `pageVerb` on v1 instead (task 1379).

## Update, 2026-12-23: `cursor_url` from the `Link` header (M18 task 1392, PG-1)

Both surfaces write a `cursor_url` page whose next URL is the `Link` header's `rel="next"` target
(UNCONFIRMED, U-28: no Go pin reads `Link`), parsed as TypeScript's `readNextLink` parses it (ruling R34): the
target only inside `<...>`, links split only outside the brackets, so a comma in a target is kept, the first
link whose space-separated `rel` holds the token `next` wins (`rel="prev next"` is next, `rel=nextfoo` is not), and a value not in the `Link` form is the URL itself. Its query is merged over the request's, each pair applied
with `option.WithQuery` as the field form does (SG `packages/pagination/pagination.go:56-65@16d4fcb9`),
matching the pinned Python base client (anthropic-sdk-python `_base_client.py:200-216@40155da`), which merges a
next URL's query over the call's. `f13-acceptance-3` is a recorded Go divergence on all four Go editions:
the second request carries `limit=2&page=2` where the scenario expects `page=2`.

## Update, 2026-12-23: the v2-only refusals on Petstore v3 and Spotify (M18 task 1338, U-11)

- v2 now writes, each **UNCONFIRMED** (v1's form in v2's types): `integer/int32` as `int64`; a query list of
  primitives or inline string enums as `[]string`; a `date-time` JSON body field as `time.Time`. Petstore v3 then
  refuses only `$shared.pet`'s use of `Category` and `Tag` on both surfaces (task 1366). The follow-up, a list of
  inline objects in a v2 response, is task 1342's. `go-fixture-refusals.spec.ts`
  pins both fixtures' exact refusals on each surface.

## Update, 2026-12-24: query parameters beside a JSON body (M18 task 1420)

- **v2** writes a method's query parameters beside its JSON body in one params struct: the body fields `json:"x"`,
  the query fields `query:"x,omitzero" json:"-"`, the shadow `MarshalJSON` and `UnmarshalJSON`, then `URLQuery`, as
  openai-go's `ItemNewParams` (OG `conversations/item.go:828-852@a157b3db`, tag v2.7.1, sent by POST at `:52`). The
  argument is `params` (`:45`). The field order is the struct's own run order, which agrees with the pin's one
  required body field before its optional query field; an optional body field before a required query field is
  **UNCONFIRMED** (U-38). (Re-cited 2026-12-24 by ruling R46: the first cite,
  openai-go@e75e3aaf, is Castiron output, which D103 item 2 does not admit.)
- **v1** writes the same struct in v1's form, `param.Field[T]` tagged `json:` or `query:`, `MarshalJSON` through
  `apijson.MarshalRoot`, then `URLQuery`. **UNCONFIRMED** (U-39): no v1 pin has both on one struct; it is L's two forms
  composed.
- A query parameter beside a **multipart** body stays refused on v2 by the `queryBesideBody` row, now re-cited for
  multipart only. Conformance scenario `f19-query-beside-body` (fixture `parameters`) sends both.
- **One Go name for a query parameter and a body field** (`api_key` beside `api-key`, both `APIKey`; R-C, 2026-12-25):
  both surfaces write `QueryAPIKey` and `BodyAPIKey`, each under its own wire name. This is the TypeScript target's rule
  (OD-66), and cloudflare-go writes the same names (`QueryDevices`, `BodyDevices`,
  `zero_trust/organization.go:1898-1900`, `main`, read 2026-12-25; not a pinned SHA). v1 used to declare the field twice
  and v2 to refuse it. Any other clash of two params fields is refused on both surfaces.

## Update, 2026-12-24: v2 path fields beside query fields, multipart bodies and alone on a GET (M18 task 1424)

- **v2** writes a path parameter that is not positional in three more scopes, each an **UNCONFIRMED** composition (U-40 beside query fields, U-41 beside a multipart body, U-42 alone on a GET) of
  H's path field (`instancevolume.go:69-75@8dd4897`) with the struct's own rule: beside query fields, in the query
  struct with its `URLQuery` (CG shows the form on v1, `r2/bucketobject.go:377-395@08b721e2`); beside a multipart
  body, in the multipart struct; and alone on a GET, sent as `nil` by H's DELETE rule. The argument is `params`
  beside query or multipart fields and `query` alone on a GET. Alone on a PUT or a PATCH it stays refused by the
  `pathField` row. The dated note is in [Go output observed, part 13](../03-stainless-reference/go-output-observed-v1-13.md).

## Update, 2026-12-24: list and map bodies sent whole with no `body_param_name` (M18 task 1425)

- **Both surfaces** write a JSON body that is a list or a map, named by no `body_param_name`, as one params field
  named after the default name `body`, `Body`, marshalled as the body itself. That holds whether the body is
  positional or is the last params field beside a v2 path field (Honcho's `peers.add`, `peers.set` and
  `peers.remove`). A list is sent by `apijson.MarshalRoot` on v1 (WG `user.go:177-182@21c4647e`) and by `shimjson`
  on v2. A map of a declared model is `map[string]<Model>Param`: pinned on v2 as a params field
  (`Configs map[string]BetaMCPToolConfigParam`, A `betamessage.go:4164@80df704`), and on v1 by the analogy of K's
  named map of params forms (`recipientpreference.go:34@4b86a0d`, **UNCONFIRMED**, U-44).
- **UNCONFIRMED** (ruling R37, U-43): no Go pin sends a map body whole or names an unnamed body `Body`. The `namedWholeBody`
  row keeps every other body sent whole (NDJSON among them) and says so in its doc comment. `findArrayBody` is now
  `findWholeBody`. The v1 conformance driver refuses a map of declared objects sent whole, which no fixture has.

## Update, 2026-12-24: paged POST methods (M18 task 1379)

- **Both surfaces** write a paged method on a POST whose body is JSON or empty, with its page parameters in the query.
  The method is the paged form already written for GET: `NewRequestConfig(ctx, http.MethodPost, path, params, &res)`,
  `Execute`, then `SetPageConfig`. Each next page is a clone of the first request, which keeps the body (ruling R33),
  so the body is sent again with every page's parameters.
- **v2** is pinned: metronome-go pages a POST with `limit` and `next_page` in the query beside a JSON body
  (MG `v1contractproduct.go:86-101, 801-828@92cc7230`, now in that pin's `reference.json`).
- A `page_number` page on a POST is **UNCONFIRMED** on v2 as well (U-37): MG's paged POST is a cursor page, and no
  pin pairs `page_number` with a POST. An httptest walks Honcho's form on both surfaces.
- **v1** is **UNCONFIRMED** (U-36): langsmith-go pages a v1 POST in the same method form, but by a body cursor
  (SL `run.go:111-126@ae48daa2`, now pinned). No v1 pin pages a POST with its page in the query.
- The `pageVerb` row now covers a query-paged method on a verb other than GET or POST, a POST whose body is not JSON
  (no pin pages one), and a body cursor on a verb with no body. Honcho's 5 POST `list`s are written on both surfaces.
- The first citation, openai-go `adminorganizationcertificate.go:123-139`, is only in e75e3aaf (Castiron output,
  inadmissible under D103); a157b3db has no admin files and pages no POST.

## Status 2026-12-24: pagination (M18 task 1399)

Go writes every pagination kind and option F13 defines on both surfaces: `cursor` (v2's previous cursor is sent; v1
pages forward only), `cursor_id`, `cursor_url` (a field or the `Link` header), `page_number`, `offset` (a total, none
or a start field), `fake_page`, header and nested fields, body cursors, `continue_on_empty_items` and paged POSTs. The
table of each kind's source page is on [F13 notes](f13-pagination-notes.md). No `f13-*` scenario keeps a Go
`notWritten` exception. One Go divergence is recorded: `f13-acceptance-3` (the `rel="next"` URL's query is laid over
the call's, as SG's field form); `f13-backward` passes since 2026-12-26 (R-G). The compositions with no pin are U-28 to U-37
and U-38 to U-46, U-49 in the [register](../07-implementation/phase-3/m18-python-go-gaps-design-appendix-v1.md).

**Update (2026-12-24, M18 task 1431, R50).** On v1 a `$shared` object model used in requests is written in `shared/shared.go` as its response struct then its `<Model>Param` form, aliased in `aliases.go`, and a root params field names it `shared.<Model>Param`, as lithic-go does (L `shared/shared.go:28,69,93@008aeaf`, `aliases.go:24-30`, `accountholder.go:756`). A `$shared` enum or union on v1 is still refused (L's enum alias form, `aliases.go:17-18`, is not written). Petstore v3 with the `$shared` block `lint --fix` closes builds Go v1.

**Update (2026-12-24, M18 task 1434).** A paged method whose item is an object no model declares (Spotify `artists.albums.list`, an `allOf` the SDK model merges) writes the item as the method's own `<Prefix><Method>Response` struct, by the unpaged method rule, and pages it as `pagination.OffsetPage[ArtistAlbumListResponse]`, on both surfaces, as L (`externalbankaccount.go:76,926@008aeaf`) and A (`betaskill.go:76,215@80df704`) page a `$ref` item. UNCONFIRMED (U-50): no pin pages an `allOf` item. A nullable or map item stays refused. Spotify now builds Go v1 and v2 with no refusal.

**Update (2026-12-23, M18 task 1339).** A deprecated method, request field and response field is written under a `Deprecated: <message>` paragraph, as lithic-go writes it (L `card.go:160-168`, `account.go:150-156@0.116.0`; the message is the `go` entry, else the default, and `deprecated` without one reads `deprecated`), so the method warning is gone; a deprecated resource still raises `Unsupported/BehaviourNotWritten`. UNCONFIRMED: where the paragraph sits beside an enum's `Any of` line, and a deprecated model's comment. The README's code blocks that call an SDK method are written from the `readme.example_requests` slot each section reads (Usage `headline`, then `default`; RequestOptions `default`; Pagination `pagination`; Errors, Timeouts, Retries and Accessing raw response data their own slot, then `default`), in the shapes of L, K and H. UNCONFIRMED: which slot each section reads, the result variable, the pagination item variable, and the client's environment line (L `README.md:57-58`), which is left out. A block whose slot is not set, names a method the README cannot call or gives a value the writer cannot write is left out with the Note `Unsupported/ReadmeBlockOmitted`.

**Update (2026-12-23, M18 task 1340).** The repository files: `SECURITY.md` and `CODEOWNERS` are written by the shared organisation-files writer from `organization.security_*` and `codeflow.code_owners` (nothing invented), and `CONTRIBUTING.md` by `ILanguageProfile.renderContributingGuide`, from the scripts the writer writes and `lib/`. UNCONFIRMED: no pinned Go repository holds any of the four files (the pins list only go files, `README.md`, `api.md`, `go.mod`, `.stats.yml`, `scripts/*`, workflows and release-please files); the guide's prose and headings are stainlex's own, and only the README's `./CONTRIBUTING.md` link (L `README.md:446-448`, K `:399-401`, H `:515-517`) is pinned. The README ends with the Contributing section linking `./CONTRIBUTING.md` (L `README.md:446-448@0.116.0`, K `:399-401`, H `:515-517`). `MIGRATION.md` is not written for Go: it is triggered only by `targets.typescript.options.node_migration`, `code_style: v2_migration` is refused, and no pin shows one; the support matrix (task 1370) says so.

**Note, 2026-12-25 (D168).** The phase renumber moves the owner of the writer gaps with no evidence and of the Go module seed from phase 3 to phase 4 (the [F23](f23-go.md) front matter says so). The mentions of `phase 3` above are the history of 2026-12-06 and are not rewritten.

**Note, 2026-12-25 (D129, D168).** The writer gaps with no pinned evidence (D116) and the wire-equality part of acceptance 3 on hypeman (check 3; D108) are owned by `phase 4`, as the open-entry list of [F23](f23-go.md) says.

**Update (2026-12-25, M8 task 735).** A JSON request body that composes declared models with `allOf` is written on both surfaces: the method's params struct holds its own fields, then embeds each composed model's params form (`BaseParam`), and every field is sent. Before, the composed models' fields were left out with no diagnostic (P1).
- **Evidence.** The pins embed on the request side: `SpendVelocityFiltersParam` ends with `VelocityLimitFiltersParam` on v1 (L `authrulev2.go:6971-6981@0.116.0`), and `AppReplaceParamsBody` embeds `AppParam` on v2, whose shadow `MarshalJSON` is copied (GG `fastedge/app.go:511-533@b5bb6af9`).
- **UNCONFIRMED.** Embedding directly in `<Resource><Method>Params`. GG's one composed body has no field of its own and sits in a `Body` field, and its spec is not pinned; no pin shows a composed body beside own fields.
- **A field the body redeclares** with the same type is written once: the model that declares it is not embedded, and its fields become the struct's own, required when either part requires them. So no field is shadowed.
- **Refused** (`method.bodyComposition`): a field the body redeclares with another type, two composed models that declare one field (Go's JSON encoder would drop both), a composed model Go does not write as an object, a field named like an embedded type, and a composed body that is not JSON. A declared model that is itself an `allOf` stays refused as a model.

**Update (2026-12-25, M8 task 736).** Each resource is written to a file of its own. Two resources whose type prefixes lower-case to one name (`foo_bar` and `foobar`), or one named like a root file of the SDK's own (`client`), took one path: a build stopped on the output writer's duplicate-path error, and a caller that writes the files itself kept only the last. The resource the config calls by the name keeps `foobar.go`, else the first by config path; the next is `foobar_.go`, then `foobar_2.go`. The order of the config never decides, and the rule is the CLI target's, so both name a resource alike. `api.md` links the file written. A `usage` resource's tests stay in `usage_test.go` unless the SDK writes its own there from the README's `headline` example. No existing fixture's file name changes. UNCONFIRMED: no pin shows a clash, so the rule and the suffix are stainlex's own.

**Update (2026-12-26, M10 conformance fixes).** Three changes to what the Go target writes, on both surfaces:
- **Request media type (R-F).** A JSON body whose operation names another JSON type (`application/vnd.api+json`,
  `application/merge-patch+json`) is sent as that type, by `option.WithHeader("Content-Type", …)` among the method's
  prepended options, so a caller's own header wins. UNCONFIRMED: no Go pin has such a body. Scenario
  `f19-json-media-types`. Python had the same fault and has the same fix.
- **Debug log (CB-2).** The OAuth2 token request runs through the request's middlewares, so `option.WithDebugLog` shows
  it, and a caller's own middleware sees it too (F18 contract 7). The log hides more: see [F18](f18-escape-hatches.md).
- **`cursor_id` pages back (R-G).** See [F13 notes](f13-pagination-notes.md).

## Shapes below a named body object, on v2 (2026-12-30)

The status page's API (F50) sends one named object as its body. On v2 the shapes below it are written now, each an
UNCONFIRMED composition of pinned rules; the spec is `go-nested-body-shapes.process.spec.ts`. v1 still refuses them.
- **`format: date`** is a `time.Time` tagged `format:"date"` in a response, a JSON body and the query string: v1's rule
  (L `authrulev2.go:9786@008aeaf`, O `scheduleforroute.go:215@f279718`) in v2's form.
- **A map of maps** is `map[string]map[string]any` and **a list of maps** `[]map[string]any`, in a response and a JSON body.
- **A map of an inline enum's values** in a JSON body is `map[string]string`, its values in the field's comment, as a list of
  them is `[]string` (A `message.go:1039-1040@80df704`).
- **A nullable inline enum** in a JSON body is written as one that is not nullable. Its Go type holds no null, so `null` is
  sent with the struct's `SetExtraFields`, and the field's comment says so.
- **A `date` read back into a params struct** with `json.Unmarshal` is parsed by the field's format tag. Before, the field
  was left unset without an error. A text that is no date is still left unset, as any value of the wrong type is.

In the query string a map of maps, a map of enum values and a list of maps stay refused.

## Models that hold themselves, inline types in request models, composed answers (2026-12-30)

`init` starts a new Go SDK on v2, so v2 may refuse nothing that v1 writes. Seven fixture specs had more findings on v2; none has now.
The specs are `go-recursive-models.process.spec.ts` and `go-request-model-shapes.process.spec.ts`.
- **A model that holds itself** outside a list or a map is held as a pointer: `Next *Node`, `*NodeParam` in v2 params and
  `param.Field[*NodeParam]` on v1. Both surfaces wrote `Next Node` in answers before, and v1 in params too, which Go does not
  compile (`invalid recursive type`), so v1's lack of a finding was no support. v2 refused it in params. UNCONFIRMED: no Go pin
  shows one.
- **A declared model that a request sends** may hold an inline object, a list of them or, when only requests use it, an
  inline enum. The struct is `<Model><Field>Param`, as A's `ToolInputSchemaParam`
  ([observed, part 6](../03-stainless-reference/go-output-observed-v1-6.md)); the enum is `<Model><Field>`, as A's
  `CacheControlEphemeralTTL`. The items of a list are named by the same rule, UNCONFIRMED.
- **An answer that composes one declared object model with fields of its own** embeds the model last, as v1 does
  (O `agency.go:49-53@f279718`), UNCONFIRMED on v2.
- **`format: float` and `uuid`** are written on v2 as on v1, and a field with a `byte`, `uuid` or date format is written in a
  JSON body and the query string whether or not it is required (UNCONFIRMED).
- **An object that says nothing of what it holds** (`type: object` alone) is an unknown value, `any` on v2 and `interface{}`
  on v1, UNCONFIRMED in Go. Only `x-stainless-empty-object` marks an object as empty
  ([extensions](../03-stainless-reference/openapi-extensions.md)). A whole answer of that kind stays refused.
- **An inline type of a request model that has another type's name**, such as `Thing` with an inline `meta` beside a model
  `ThingMeta` (both `ThingMetaParam`), refuses `Thing` alone and names both, so `--skip-unsupported` leaves out `Thing`
  and what uses it, not the whole SDK. The members the two types share are not reported again.
- **A refused property is named once**, whether its response struct, its params form or both cannot hold it.

Still refused on both surfaces: a union of plain values, such as `oneOf: [integer, array of numbers]`, in a request. v2
needs the `Of…` request unions for it.

**What v1 still refuses of the status page's API** (44 findings before this work, on the surface without `enable_v2`): a path parameter that
is not positional (20), which CG shows as `AccountID param.Field[string]` with a `path` tag (CG `r2/bucketobject.go:377-395@08b721e2`),
an inline object in a JSON body (15), a nullable body field (3), the shapes above in responses (5), and one clash of names (1, since closed by `init`). `init` starts a new Go SDK on v2 ([F9](f09-config-bootstrap.md)).
