---
title: M18 Python and Go gaps design, part 2 (v1) — the Python and Go shapes
version: 1
status: draft 2026-12-15, every choice pending the maintainer's decisions (design §0)
milestone: M18
---

# M18 Python and Go gaps design, part 2

The second page of the [M18 design](m18-python-go-gaps-design-v1.md): §7 (Python, P1–P8) and §8 (Go, G1–G13). The
decisions H-1 to H-26 and the evidence letters (H, A, O, I, P; L, K, Y, AG, OG; B) are on that page, §0 and §1.3.
Paths without a package are under `packages/targets/python/src` (§7) or `packages/targets/go/src` (§8). Nothing here
is decided: each "Recommended (pending maintainer decision)" waits on the H-row it names.

Every shape fix follows one pattern: lift the refusal row from the target's registry (design §6.2, task 1312), write
the shape from the shared SDK model the TypeScript target already reads, and prove it with a golden, a parity
expectation where a pin shows it, and a conformance scenario on the wire. Counts quoted are from the evaluation's
transcripts (SG = `sdk-generation/transcript`, MG = `migration/transcript`), checked in the
[appendix](m18-python-go-gaps-design-appendix-v1.md) §C.

---

## 7. Python

### 7.1 P1 — non-string path parameters (6 Petstore methods)

- **Root cause.** `toPositionalRefusal` (`constants/unwritable-shape-rules.constant.ts:377-385`) refuses a positional
  path parameter whose scalar is not `str`; a second rule (`:420-422`) refuses the non-positional case. The writer
  also emits `if not x: raise ValueError(...)` for every path parameter (`services/resource-method.service.ts:330-335`),
  wrong for an `int` because `0` is falsy. The runtime is fine: `path_template` passes any value through `str()`
  (O `_utils/_path.py:66-73`). TypeScript writes any scalar (`typescript/src/services/method-shape.service.ts:369`).
- **Stainless.** No pinned Python SDK has a non-string path parameter. UNCONFIRMED until task 1310.
- **Design.** Admit `int`, `float` and `bool` scalars in both rules; annotate `pet_id: int`; fill through
  `path_template`. The empty-value guard stays for `str` only (H-14).
- **Tests.** A Petstore `pets.retrieve` golden; a conformance case calling with `0` and asserting `/pet/0`; the
  refusal spec updated. **Size S.**

### 7.2 P2 — a body sent whole (8 Honcho methods)

- **Root cause.** `services/params-file.service.ts:234` refuses any method with `bodyParameterName`. The shared IR
  already places a whole body (`packages/sdk-model/src/constants/whole-body-placement.constant.ts:33-124`), and
  TypeScript writes it (`request-entry.service.ts:115`, `method-shape.service.ts:403`).
- **Stainless (seen).** H `resources/workspaces/sessions/peers.py:112-153`: `add(self, session_id, *, workspace_id,
  body: Dict[str, SessionPeerConfigParam], …)` sending `body=maybe_transform(body, peer_add_params.PeerAddParams)`;
  `:201-238` `remove(…, body: SequenceNotStr[str])` sending `maybe_transform(body, SequenceNotStr[str])`; the params
  modules keep `body: Required[...]` (`types/workspaces/sessions/peer_add_params.py:13-17`).
- **Design.** A keyword-only `body` argument typed from the whole-body schema; a params `TypedDict` with
  `body: Required[...]`; the transform target as H writes it (the params class for a map, the annotation for an array,
  H's own split, kept for parity).
- **Tests.** Goldens equal to H's `peers.py` and `peer_*_params.py`; Honcho parity's `NotYetWritten` rows fall from 10
  to the ones §7.3–§7.5 lift (`test/parity/python-parity-expectations.ts:71-79`); an array-body conformance case.
  **Size M.**

### 7.3 P3 — offset pagination (Spotify, every paginated method)

- **Root cause.** `services/pagination-scheme.service.ts:136-140`: `writtenKinds` (`:23-55`) has no
  `PaginationKind.offset`. The IR defines the offset purposes (`packages/sdk-model/src/constants/pagination-purposes.constant.ts:22,54,70`);
  TypeScript pages by offset (`typescript/src/services/page-navigation.service.ts:30,96-99,199`).
- **Stainless.** No pinned Python SDK has an offset page; B's TypeScript `SkipLimitPage` (`src/core/pagination.ts:110-170`:
  next offset `skip + len(items)`, stop at `total`) is the only Stainless evidence. UNCONFIRMED until task 1310.
- **Design.** A `writtenKinds.offset` entry (response purposes `items`, `offset_total_count_field`,
  `offset_count_start_field`; request `offset_count_param`), the page classes named from the config scheme as for the
  other kinds, and `next_page_info` ported from the TypeScript writer under [F13](../../02-spec/f13-pagination.md)'s
  offset stop rules (stop on total, on an empty page).
- **Tests.** A `pagination-file.service.spec` golden; a conformance walk in the `pagination-single` style (three pages,
  stop on total, stop on empty); the Spotify build writes Python. **Size M.**

### 7.4 P4 — `page` pagination with a plain `total` (Honcho)

- **Root cause.** `findPropertyProblem` (`services/pagination-scheme.service.ts:172-189`) refuses a response field
  with no purpose ("has the purpose none"); request fields with none already pass (`:146-149`).
- **Stainless (seen).** H's config declares `total` and `size` with no purpose (`openapi.stainless.yml:136-165`), and
  H writes them as plain optional fields (`pagination.py:13-17`: `total: Optional[int] = None`, `items`, `page`, `size`,
  `pages`). F13 already records H's order (`f13-pagination.md:279`).
- **Design.** Accept a purpose-less response field as `Optional[...] = None` in config order; the `fields` mapping
  (`:118-120`) already writes them.
- **Tests.** A golden equal to H `pagination.py:13-37`; the Honcho parity row. **Size S.**

### 7.5 P5 — an object inside a map (`DeriverStatus`)

- **Root cause.** The refusal is `services/python-annotation.service.ts:327-328` (twin `python-class.service.ts:413`);
  the cause is the shared IR: `nested-type-naming.service.ts:195-198` (`packages/sdk-model/src/services`) returns a map
  unchanged, so the object in its `additionalProperties` gets no `nestedName`. TypeScript writes it inline
  (`type-declaration.service.ts:292-296`); Python cannot.
- **Stainless (seen).** H `types/deriver_status.py:7-40`: `__all__ = ["DeriverStatus", "Sessions"]`,
  `class Sessions(BaseModel)`, `sessions: Optional[Dict[str, Sessions]] = None` (the property's name, PascalCase, not
  singularised).
- **Design (H-16 (a)).** `nameNestedObject` recurses into a map's `additionalProperties` with the property's own name.
  TypeScript then declares a named interface where it wrote an inline type (TS naming UNCONFIRMED; goldens show the
  diff before it lands; §13).
- **Tests.** A golden equal to H `deriver_status.py`; the TypeScript golden diff reviewed. **Size M.**

### 7.6 P6 — an alias on a formatted value (`shipDate`)

- **Root cause.** `services/python-class.service.ts:316-323` throws when the annotation is already `Annotated[...]`
  (a date with `PropertyInfo(format="iso8601")`), because it cannot add a second `PropertyInfo`.
- **Stainless.** Alias (A `types/beta/file_list_params.py:33`) and format (O `types/arrival_and_departure_list_params.py:21`)
  appear apart; the runtime takes both keywords together (H `_utils/_transform.py:55-68`). The combined form is
  UNCONFIRMED until task 1310.
- **Design.** The annotation service returns the format separately; the class service writes one
  `PropertyInfo(alias="shipDate", format="iso8601")`.
- **Tests.** A Petstore `store.orders.create` golden; a conformance case asserting the wire key `shipDate` with an ISO
  string. **Size S.**

### 7.7 P7 — two parameters with one Python name (`users.update`)

- **Root cause.** `isNameTaken` (`constants/unwritable-shape-rules.constant.ts:425`), fed by
  `services/resource-method-parts.service.ts:244-268`, refuses (UNCONFIRMED since task 476;
  `python-wire-names.spec.ts:271`). TypeScript has no clash: path arguments are positional, apart from the params object.
- **Stainless.** No pin shows a rename. UNCONFIRMED until task 1310.
- **Design (H-15 (a)).** The path parameter becomes `path_<name>`; the body keyword stays `username`. The wire is
  unchanged (`path_template` fills by placeholder).
- **Tests.** A `users.update` golden; a conformance case asserting the path and the body. **Size S.**

### 7.8 P8 — the params twin of a `$shared` model (Petstore `pets.create`, `pets.update`)

- **Root cause.** `toParamTwinModulePath` (`services/python-layout.service.ts:350-357`) throws for a `$shared`
  resource (`model-file.service.spec.ts:267-281`). The full message is in SG `06-lint-petstore-tuned.txt`: "The python
  target cannot write method pets.update: the params twin of a $shared model yet (F22 (M5))".
- **Stainless.** P only (`types/shared_params/__init__.py:1-16`, `shared_params/function_definition.py:13`, imported
  as `from ..shared_params.metadata import Metadata`); a lead under ON-66, UNCONFIRMED until task 1310.
- **Design.** Write the twin at `types/shared_params/<module>.py` under the model's own name, with an `__init__` of
  re-exports, imported from params modules as P does.
- **Tests.** A golden against the P lead; a fixture with a `$shared` model in a request. **Size M.**

---

## 8. Go

### 8.1 Which surface (H-13)

The evaluation ran the default v1 surface (`services/surface-selection.service.ts:47`). A scratch rebuild on v2 (M18
research, 2026-12-15): v2 writes G3, G4's binary body and G5's `image` (a raw `io.Reader` body), and still refuses G1,
G2, G6, G7 and G4's array; it adds G10's rows. **Recommended (a):** fix both surfaces; v1 SDKs migrated from Stainless
keep their surface (P2), new SDKs follow current Stainless Go.

### 8.2 G1 — path parameters (6 Petstore methods)

- **Root cause.** A path parameter is written only when it maps to `string`: v1 `services/go-unwritable-shape-finder.service.ts:370-373`,
  v2 `services/param-type.service.ts:250-252`; anything else falls to "path parameter X" (v1 `:356`, v2 `:229`). The
  path is always `%s` (`constants/go-method-result.constant.ts:169-185`).
- **Stainless.** No pin has a non-string path argument (all eight searched; `%v` appears only for header values,
  L `card.go:55`). UNCONFIRMED until task 1310.
- **Design.** Integer and number positional arguments (`petID int64`), formatted with `%v` (as L formats headers).
- **Tests.** A golden (gofmt and `go vet`); a conformance fixture with `{id: integer}`; `go-parity-refusals.ts`
  updated. **Size M** (both surfaces).
- **Note (2026-12-23, task 1330, from task 1310's evidence).** The "Stainless" line above is superseded: U-2 shows
  an integer path argument on both surfaces (WG `pet.go:50, 52`, CG `dlpdatasetupload.go:67, 79` on v1; GG
  `fastedge/app.go:109, 111` on v2). The verb is per argument: `%v` for an integer, `%s` kept for a string (CG mixes
  both in one path), and only a string keeps its empty-value check. A number (`float64`) stays UNCONFIRMED.
  `go-parity-refusals.ts` needed no change: no parity fixture has a non-string path parameter.

### 8.3 G2 — header parameters (`api_key`)

- **Root cause.** v1 writes no header parameter (`isWrittenV1Parameter`, `go-unwritable-shape-finder.service.ts:362-389`).
  v2 has header fields (`services/param-header.service.ts:98-109`) yet refuses this optional string on a DELETE; the
  cause is UNVERIFIED (likely `isFieldOfScope`, `param-type.service.ts:254-257`).
- **Stainless (seen).** v1: L `card.go:1324` `IdempotencyKey param.Field[string] \`header:"Idempotency-Key"\`` and
  `card.go:54-55` the `opts = append(opts, option.WithHeader(…, fmt.Sprintf("%v", …)))` prelude; v2: AG `betafile.go:51`.
- **Design.** v1 header fields in L's form; the v2 refusal traced and widened.
- **Tests.** Goldens against L `card.go` and AG `betafile.go`; conformance header scenarios. **Size M.**
- **Note (2026-12-23, task 1331).** U-10 traced: the v2 cause is `ParamHeaderService.toHeaderFieldType`, which wrote
  only an optional list of an open enum (AG's only header form), not `isFieldOfScope`. AG `betafile.go:51` is that
  list form, so the v2 scalar header (`param.Opt[T]`, sent when `Valid()`) is written by analogy with L's v1 form and
  marked UNCONFIRMED; so is a v1 header alone on a method (v2's argument names, no `MarshalJSON`).

### 8.4 G3 — a query parameter beside a body (`pets.upload_image`, v1)

- **Root cause.** v1 writes query fields only when there are no body fields (`services/v1-type.service.ts:170`) and
  has no raw body (`constants/go-raw-content.constant.ts:110-111`).
- **Stainless.** Y `volume.go:76-82, 185-222` (v2: `body io.Reader` plus a query struct). No v1 pin (L's upload is
  hand-written, `go-raw-content.constant.ts:104-105`). The v1 port is UNCONFIRMED.
- **Design.** Port Y's raw body and query form to v1. **Tests.** A golden; a conformance upload case. **Size M.**
- **Note (2026-12-23, task 1335; maintainer ruling on task 1310, U-9).** The Stainless Petstore upload is multipart,
  not a raw body (WG `pet.go:101, 330-333`). A v1 raw body is CG's form: a positional `body io.Reader` before the
  params, sent with `option.WithRequestBody(<media type>, body)` prepended after the options merge, and the params
  struct beside it, named `params`, declares `MarshalMultipart` (CG `r2/bucketobject.go:169, 178`,
  `zero_trust/dlpdatasetupload.go:67, 70, 311-324@08b721e2`). A raw body together with query fields (then
  `MarshalMultipart` before `URLQuery`, as H on v2) is **UNCONFIRMED** on v1: no pin has both on one method. A
  `text/*` body takes the same form, UNCONFIRMED as on v2. Conformance scenario `f15-binary-body-query` (fixture
  `parameters`).

### 8.5 G4 and G5 — a whole body that is an array (`users.create_with_list`)

- **Root cause.** `listUnwrittenContentParts` (`go-raw-content.constant.ts:143-146`) refuses a `bodyParameterName`
  that is not a raw body; G5's "body parameter users" is the same parameter failing the params rule. A model whole body
  is already root-marshalled (`constants/go-params-methods.constant.ts:47`, `v1-struct.service.ts:157`).
- **Stainless.** K `user.go:435-440` (`MarshalJSON` → `apijson.MarshalRoot(r.IdentifyUserRequest)`) and Y
  `instance.go:1787` root-marshal a model; no pin root-marshals an array. UNCONFIRMED until task 1310.
- **Design.** The same root-marshal form over a slice field (`Users []UserParam`). Binary bodies: §8.4.
- **Tests.** A golden with `go vet`; an array-body conformance case. **Size M.**
- **Note (2026-12-23, task 1334; maintainer ruling on task 1310, U-7).** The design line above is superseded: the
  Stainless Petstore Go SDKs name the field `Items`, from the config's `body_param_name: items`, as a bare list
  tagged `json:"items,required"` (`UserNewWithListParams{Items []UserParam}`, `MarshalJSON` returning
  `apijson.MarshalRoot(r.Items)`; WG `user.go:86, 177-183@21c4647e`, EG `user/user.go:85, 182-187`). The field takes
  the body parameter's name, and the `required` tag is written whether the body is required or not (the upstream
  Petstore body is optional). Seen on v1; v2 holds the list in the form it holds a model body whole
  (`shimjson.Marshal(r.Items)`), **UNCONFIRMED**. Conformance scenario `f19-array-body` (fixture `parameters`).

### 8.6 G6 — a map response (`store.inventory`)

- **Root cause.** `toResponseType` returns no map type (`services/go-type.service.ts:141-149`); v1
  (`v1-type.service.ts:276-277`) and v2 (`response-type.service.ts:164-183`) return `undefined`; v2's `toMapType`
  exists for fields only (`go-type.service.ts:168-170`).
- **Stainless.** Y `instance.go:695` `map[string]int64` as a field; top-level `res *[]T` exists (Y `build.go:56`); no
  `res *map[...]`. UNCONFIRMED until task 1310.
- **Design.** A primitive-valued map result `res *map[string]int64`, decoded by `apijson`.
- **Tests.** A golden; a mock round-trip. **Size S.**
- **Note, 2026-12-23 (task 1332; maintainer ruling on task 1310, U-8).** The pinned evidence overrides the
  design line above: Stainless declares a named type, `type StoreInventoryResponse map[string]int64`, and the
  method returns `res *StoreInventoryResponse` (WG `store.go:45, 52@21c4647e`, EG `store/store.go:45, 52`). Both
  surfaces write that form; it is seen on v1 only and UNCONFIRMED on v2.

### 8.7 G7 — a `$shared` model using a resource model (`Pet` → `Category`, `Tag`)

- **Root cause.** `services/shared-file.service.ts:120-131`: package `shared` cannot import the root package. The
  config came from `init` putting `Pet` in `$shared` without `Category` and `Tag`.
- **Stainless (seen).** Every pin's `shared/shared.go:5` imports only `internal/*`; shared models use shared models.
- **Design.** A lint Error `Model/SharedUsesUnshared` (name on the names page) with a patch moving the used models to
  `$shared`; `init` keeps `$shared` closed over what it references (task 1366).
- **Tests.** A config lint spec with the patch; an `init` spec on Petstore v3. **Size M.**

### 8.8 G8 — offset pagination (3 Spotify methods)

- **Root cause.** v1 `services/v1-pagination-scheme.service.ts:130-160` (message at `:157`); v2
  `pagination-scheme.service.ts:232,238`.
- **Stainless.** No pin has an offset page (L `CursorPage`, `SinglePage`; K four cursor kinds; AG `Page`, `TokenPage`,
  `PageCursor`; OG four; confirmed by `f23-go-status.md:154`). UNCONFIRMED until task 1310.
- **Design.** `OffsetPage[T]` and `OffsetPageAutoPager[T]` by analogy with AG's `Page` (`requestconfig`,
  `SetPageConfig`, `GetNextPage`), F13's offset rules, on both surfaces; the type name comes from the config scheme.
- **Tests.** The F13 offset conformance scenarios; a golden; go parity. **Size L.**
- **Note, 2026-12-23 (task 1336).** Task 1310 found a v2 pin: gcore-go's `OffsetPage`
  (GG `packages/pagination/pagination.go:124-230@b5bb6af9`), so v2 follows it rather than an analogy with AG's `Page`;
  v1 ports it into L's page shape and stays UNCONFIRMED. By the maintainer's ruling (a), `f13-offset` moved to its own
  `pagination-offset` fixture, since `pagination` also holds schemes Go refuses; it passes on both Go surfaces.

### 8.9 G9 — `targets.go.enable_v2` silently ignored

`enable_v2` takes effect only under `targets.go.options.enable_v2` (`surface-selection.service.ts:47`); at
`targets.go.enable_v2` it raises nothing, against P1. The key's documented place is checked against
[config reference, targets](../../03-stainless-reference/config-reference-targets.md) in task 1337; the misplaced
form raises the undocumented-key Warning with a "did you mean `options.enable_v2`" fix. **Size S.**

### 8.10 G10 — the v2-only refusals

From the scratch v2 rebuild: `integer/int32` properties (`Order.quantity`, `User.userStatus`, `APIResponse.code`;
`int32` is v1-only at `constants/go-formats.constant.ts:32`); the query array `pets.find_by_tags tags`; the body
parameter `store.orders.create shipDate`; Spotify `albums.list` and `search.query` responses; `search.query`'s `type`
query parameter; the page item of `artists.albums.list`. Each gets a refusal-row trace and the v1 form ported where
v1 writes it. Causes UNVERIFIED beyond `int32`. **Size M.**

**Note (2026-12-23, task 1338; U-11 traced).** Rebuilt on v2 from the vendored fixtures
(`test/fixtures/openapi/petstore-v3`, `spotify`; maintainer ruling on task 1338):
- `int32` (`Order.quantity`, `User.userStatus`, `ApiResponse.code`, and `store.inventory`'s `int32` map values):
  `goFormats` listed `integer/int32` for v1 only. Written as `int64` on v2 as on v1, UNCONFIRMED (no v2 pin's spec
  has one). It also unblocks `users.create_with_list` and the `Order` and `User` params forms.
- `pets.find_by_tags tags` and Spotify `search.query type`: `ParamTypeService.toMapOrListType` wrote a list only in
  a JSON body. A query list of primitives or inline string enums is now v1's `[]string` in v2's form
  (`query:"tags,omitzero" json:"-"`), UNCONFIRMED.
- `store.orders.create shipDate`: `GoTypeService.toParamsPrimitiveType` refused a tagged format but a required string.
  A `date-time` in a JSON body is now v1's `time.Time` field (L `authrulev2backtest.go:204-206@008aeaf`) in v2's
  `param.Opt[time.Time]` form, UNCONFIRMED.
- Spotify `albums.list` and `search.query` responses: `ResponseTypeService.toListType` writes no list of inline
  objects (`ManyAlbums.albums`, `SearchItems`' pages), which v1 writes as `[]<Owner><Singular>`
  (`V1InlineObjectService`). Porting that naming and its item structs to v2 is more than this M: a named follow-up
  on F23.
- Spotify `artists.albums.list`'s page item (an `allOf` object no model declares, refused on both surfaces) is
  pagination: the Go pagination lane's (tasks 1381 onwards).
- `go-fixture-refusals.spec.ts` pins each fixture's exact v1 and v2 refusal list, so a change to it is deliberate.

**Note (2026-12-23, task 1342; maintainer ruling (a)).** The follow-up is done. A v2 response field holding a list
of plain, non-nullable inline objects is `[]<Owner><Singular>`, and the item's own inline types are named under the
singular (`AlbumListResponseAlbumArtist`), as v2's params lists are (A `messagebatch.go:534@80df704`, H
`instance.go:1504-1548@8dd4897`), not under v1's plural. UNCONFIRMED: no admitted pin shows it in a v2 response
(openai-go's are Castiron output). `ResponseInlineObjectService` holds the rule; the v2 name listing moved to
`ResponseDeclaredNameService` to keep `ResponseStructService` under the line cap. Spotify's Go refusals on both
surfaces are now the page item only (the pagination lane's).

### 8.11 G11 and G12 — deprecation, README examples, repository files

SG `22-lint-spotify-nopage.txt`: "The go target: method albums.list: deprecation is not written yet (F23 (M5))" and
README sections whose "code example is left out, because no pinned README states which method it calls"; SG `23-…`:
no `CONTRIBUTING.md`, `SECURITY.md`, `CODEOWNERS` or `MIGRATION.md`. The deprecation follows L's `// Deprecated:`
comments (pinned; cited in task 1339); the README examples take the method `readme.example_requests` names, as
TypeScript does; the repository files follow the pinned Go repos' files (task 1340). **Sizes M and S.**

### 8.12 G13 — a client whose operations need credentials no option supplies

SG `06-lint-petstore-tuned.txt`: "The go target cannot write client: 7 operation(s) require credentials that no
client option supplies, for example pets.create (one of: petstore_auth)". The cause is UNVERIFIED; task 1341 traces it
and either writes the option or turns it into a config fix. **Size S** (trace), follow-up sized by it.
