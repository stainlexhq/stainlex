---
id: F23
title: Go target status notes
status: notes
area: target
phase: 2
depends_on: [F23]
stainless_keys: []
---

# Go target status notes

Dated status notes kept out of [Go target](f23-go.md) to hold that page under the 400-line budget. Front matter and
`stainless_keys` stay on the main page.

## Update, 2026-12-23: lists of inline objects in a v2 response (M18 task 1342)

v2 writes `[]<Owner><Singular>`, the item's inline types under the singular (`AlbumListResponseAlbumArtist`), as v2's
params lists (A `messagebatch.go:534@80df704`), **UNCONFIRMED** (ruling (a); openai-go is Castiron). Spotify: pagination only.

## Update, 2026-12-23: the v2-only refusals on Petstore v3 and Spotify (M18 task 1338, U-11)

- v2 now writes, each **UNCONFIRMED** (v1's form in v2's types): `integer/int32` as `int64`; a query list of
  primitives or inline string enums as `[]string`; a `date-time` JSON body field as `time.Time`. Petstore v3 then
  refuses only `$shared.pet`'s use of `Category` and `Tag` on both surfaces (task 1366). The follow-up, a list of
  inline objects in a v2 response, is task 1342's. `go-fixture-refusals.spec.ts`
  pins both fixtures' exact refusals on each surface.

## Update, 2026-12-23: a raw body on v1, beside query parameters (M18 task 1335, U-9)

v1 writes a binary or `text/*` body in CG's v1 form: a positional `body io.Reader` before `params`, sent with
`option.WithRequestBody` after the options merge, the params struct declaring CG's `MarshalMultipart` before its
`URLQuery` (CG `r2/bucketobject.go:169, 178`, `zero_trust/dlpdatasetupload.go:311-324@08b721e2`). Beside query
fields, and as `text/*`, it is **UNCONFIRMED**. A raw response stays refused on v1. Scenario `f15-binary-body-query`.

## Update, 2026-12-23: a JSON body that is a list, sent whole (M18 task 1334, U-7)

v1 holds the list in one bare field named for the body parameter, tagged `json:"<name>,required"` whatever the
body's requiredness, with `MarshalJSON` returning `apijson.MarshalRoot(r.<Field>)` (`Items []UserParam`, WG
`user.go:177-183@21c4647e`). v2 holds it as a model body held whole (`shimjson.Marshal(r.<Field>)`),
**UNCONFIRMED**. Scenario `f19-array-body`; the v1 driver builds each element property by property.

## Update, 2026-12-23: header parameters on both surfaces (M18 task 1331, U-10)

- **v1** writes a scalar header parameter in L's form: a `param.Field[T]` field declared after the body or query
  fields, tagged `header:"<wire name>"`, and sent before the options merge with `if params.X.Present { opts =
  append(opts, option.WithHeader("<wire name>", fmt.Sprintf("%v", params.X))) }` (L `card.go:54-55, 1324@008aeaf`).
  Beside body fields the argument is `params`, as in L. A header alone takes v2's names (`body`, `query` on a GET),
  its argument is not sent (`nil`), and its struct declares no `MarshalJSON`, as v2's header-only structs declare
  none (AG `betafile.go:229-233`): **UNCONFIRMED** on v1, as is a non-string scalar header (L's are strings).
- **v2** refused the Petstore's optional `api_key` because `ParamHeaderService.toHeaderFieldType` wrote only an
  optional list of an open enum (AG `betafile.go:51`), not because of `isFieldOfScope` (U-10 traced). An optional
  unformatted scalar header is now `param.Opt[T]` tagged `header:"<wire name>,omitzero" json:"-"`, sent when
  `Valid()`: L's v1 form over v2's optional type, **UNCONFIRMED** (no v2 pin has a scalar header). A required,
  nullable or second header, or one beside a body constant, stays refused, now by the `method.headerParameter` row
  on both surfaces. Conformance scenario `f19-header-optional` (fixture `parameters`) checks a set and an unset
  header.
- **Since the review of task 1331 (2026-12-23)** v1 refuses what v2 refuses and no pin shows: a required header
  (its `.Present` send would not enforce it) and a second header on one method, through the same
  `method.headerParameter` row. A v1 header beside query fields (a `params` struct with `URLQuery`) stays written,
  **UNCONFIRMED** (L's one header sits beside a body).

## Update, 2026-12-23: integer path parameters (M18 task 1330, U-2)

Both surfaces write a positional path parameter of an integer type as an `int64` argument (`petID int64`) and put it
in the path with `%v` (`fmt.Sprintf("pet/%v", petID)`); a string keeps `%s` and its empty-value check, and an integer
has no such check. Seen on v1 (WG `pet.go:50, 52@21c4647e`; CG `zero_trust/dlpdatasetupload.go:67, 79@08b721e2`,
a string and an integer in one path) and v2 (GG `fastedge/app.go:109, 111@b5bb6af9`). A number is written the same way
as `float64`, **UNCONFIRMED** (no pin has one). Any other positional path type (a boolean, a formatted string, an
enum) is still refused, now by its own registry row `method.pathParameter`. The generated tests and the conformance
driver pass the argument as its Go type; conformance scenario `f19-integer-path` (fixture `parameters`) checks
`0` → `/pets/0`.

## Update, 2026-12-23: the credentials refusal traced (M18 task 1341, U-12)

SG `06` printed `7 operation(s) require credentials that no client option supplies` for Petstore. The refusal is
correct, not a writer bug. The tuned Petstore config binds only `api_key`
(`client_settings.opts.api_key.auth.security_scheme`), while the seven guarded operations (`pets.create`,
`pets.update`, `pets.delete`, and four more) declare only `petstore_auth` (OAuth2, implicit flow), which no option
names. `GoSecuritySchemeShapeService.listUnsatisfiedOperationShapes` therefore finds no alternative whose schemes
are all supplied. The TypeScript writer refuses the same config. Spotify is unaffected: `access_token` binds
`oauth_2_0`, the only scheme.

The gap was the message: TypeScript names the unbound schemes and the config key to set, Go did not. Go now says
`Schemes with no option: petstore_auth. Bind a client option to each scheme of one alternative with
client_settings.opts.<name>.auth: { security_scheme: <scheme> }`. The refusal itself and its verdict are unchanged.
Binding `petstore_auth` as a second option (for example a bearer-role `access_token`) is the user's config fix; which
role an OAuth2 implicit flow should bind to is not pinned, so no default is written.

## Update, 2026-11-22: the unwritable-shape finder, the Go codes and option honouring (M5 task 460)

`GoUnwritableShapeFinder` replaces the walking skeleton's scope check of M4 task 326. It is the one source of Go
refusals and findings, and `GoWriter.inspect` is its `inspect`. Every Go refusal is now an `Unsupported/NotYetWritten`
shape of kind `notYetWritten`, as Python's have been since task 417, and the skeleton kind `outsideSkeleton` is gone.
The declared-model half sits in `GoModelShapeFinder`.

- **`Go/NameNotAllowed` reaches the collector as a Note**, on both surfaces. This corrects the task 455 line on the main page,
  which said it did not: writer-kit's `ITargetWarning` has carried a severity since the Python task 455 follow-up, and
  core raises a Note beside the shapes. v2 now raises it too, for the TTL values 450-N refuses. The value's one
  refusal, by the property, model or parameter its type is, is owned by phase 3 as plan correction 5 says.
- **`Go/AddedParamsSuffix` and `Go/SchemaVariantTypeNotSupported` stay unraised.** In one build, a params type gains
  `Param` only when `remove_params_suffix` is set and a model shared by params and responses keeps the suffix
  ([Go target](../03-stainless-reference/targets/go.md)). That key is still refused, and the writer names every
  params form `<Model>Param`, so the Warning comes with honouring `remove_params_suffix`. The catalogue names no
  variant type that Stainless's Go refuses. Raising either code now would invent its trigger.
- **The six `Config/NotYetHonoured` options of M5 design §3.2.** The four config keys are reported by the config's
  unhonoured-key report:
  - `union_property_getters` and `path_param_encoding` only once set off their documented default, `true`;
  - `subtle_union_naming` and `remove_params_suffix` have no documented default, so they report whenever set.

  The two spec extensions are carried in the SDK model (D31). The Go writer raises each use of one set to `true` as
  an Error beside one refusal owned by phase 3. `x-stainless-nominal`, on a model, a property or a parameter, is
  refused by the type it is. `x-stainless-go-rename-response-model`, on a model, gets a shape of its own, because
  nothing else refuses it. A refusal is owned by phase 3 only when it names its subject alone
  and that subject's type holds a nominal type or an unnamed value. Naming the subject alone means exactly
  `property <name>`, the model's own type, or exactly `<location> parameter <name>`. A refusal that names an M5
  cause stays F23 (M5): the params form, a query parameter beside a body, or a list of enums.
- **Known fragility.** The owner is found by matching the refusal's description against those forms, because the
  type services return descriptions, not structured problems. A changed description silently moves its refusal
  back to F23 (M5). The exact-list specs catch that for the forms they cover.
- **`client_name` is honoured.** It names the client struct, its `New<Name>` constructor and `client.go`'s receivers.
  The conformance driver reaches the client through a `sdkClient` alias. A name that is not an exported Go identifier
  is refused. The doc wording of a renamed client is UNCONFIRMED, as no pin shows one.
- **Still reported.** Design §3.2 lists other options as honoured, but nothing writes them yet, so they stay
  `Config/NotYetHonoured`:
  - `code_style`: its meaning is UNCONFIRMED;
  - `option_package_name`: the rename reaches every runtime import;
  - `back_compat_options_field_name`: the private field's spelling is not stated;
  - `nullable_map_items`: nullable items are refused on both surfaces;
  - `escape_html_in_json`: task 457 owns it.

## Update, 2026-12-06: follow-up 460-K re-owned

Follow-up 460-K asked for the four keys above to be written. None can be written from the pinned sources, so each
stays `Config/NotYetHonoured` with its own reason and owner (no key is silently ignored, P1; nothing is invented):

| Key | Why it cannot be written now | Owner |
|---|---|---|
| `code_style` | The config reference calls it undocumented and its meaning UNCONFIRMED; no pinned SDK carries a `stainless.yml` that sets it ([go-output-observed-v1-3](../03-stainless-reference/go-output-observed-v1-3.md) item 6). | Phase 3, re-check on new evidence |
| `option_package_name` | The reference gives only "name of the options package". Whether it renames the directory, the package clause or both is not shown: no pinned Go SDK uses a name other than `option`. | Phase 3, re-check on new evidence |
| `back_compat_options_field_name` | The reference says `false` makes the `Options` field private, not what it is spelled. No pin shows the private form. | Phase 3, re-check on new evidence |
| `nullable_map_items` | The reference says only "pointer element types for nullable map and array items (V2 only)". No pinned Go SDK shows a nullable item ([go-output-observed-v1-11](../03-stainless-reference/go-output-observed-v1-11.md): "Still refused (no pin)"), so its output is unobserved, and a nullable item is refused on both surfaces today. | Phase 3 (§5), with nullable values |

## Update, 2026-11-28: streaming (M5 task 456)

Go writes streaming on v2 and refuses it on v1.
- **What is written.** Three method shapes are written, each from a bannered pin:
  - **A stream a param switches on.** The method is written without the switch. A `<Method>Streaming` twin sets the
    switch with `option.WithJSONSet(<switch>, true)` and returns `*ssestream.Stream[<Event>]`. The params type has no
    switch field (A message.go:55-91, 9089@80df704).
  - **A server-sent event stream that always streams.** Only `<Method>Streaming` is written. It prepends
    `Accept: text/event-stream` (H build.go:83-97@8dd4897).
  - **A JSON Lines stream.** Only `<Method>Streaming` is written. It prepends `Accept: application/x-jsonl` and returns
    `*jsonl.Stream[<Event>]` (A messagebatch.go:158-171@80df704).
- **The runtime.**
  - **`packages/ssestream/ssestream.go` is now a template.** The `on_event` handlers are written into its event loop,
    fresh to F14, and A's single-source switch is not mirrored (go-output-observed-v1-3). The default handler, one
    fallthrough `yield`, writes H's loop body line for line. An event with no data is skipped (F14 contract 1); H's
    decoder would hand it on.
  - **`packages/jsonl/jsonl.go` ships only beside a JSON Lines method** (clause (c): A betamessagebatch.go:176@80df704).
    Its bodies are written fresh: each line that is not blank is one value (F14 contract 6), its line loop takes the
    `data_starts_with` and fallthrough handlers, and `Close` is safe on a stream made with an error.
- **Handler actions.**
  - `done` reads to the end.
  - `break` closes the body unread.
  - `error` returns A's plain error, `received error while streaming: <data>`. With `error_property`, the error carries
    the property instead of the data.
  - `yield` with a truthy `error_property` returns the same error.
  - Both errors and the truthiness rule are UNCONFIRMED.
- **The conformance driver** runs `consumeStream`: `Next` and `Current`, then `Close`, after `breakAfter` items when it
  is given. For a dual-mode method, the call's switch argument picks `New` or `NewStreaming`.
- **Refused on v2** (F23 (M5), UNCONFIRMED, as no pin shows them):
  - a stream skipped for Go;
  - a paged stream;
  - events that are not a declared object model;
  - a JSON Lines stream a param switches on;
  - a switch that is not a boolean body field;
  - a JSON Lines response with no `streaming` block, beside `on_event` rules that change how a line is read.
- **Refused on v1, owned by phase 3.** Task 440 found no v1 SSE or JSON Lines in K, O or L. The 14 scenarios of the
  `streaming`, `streaming-default`, `streaming-jsonl` and `streaming-handlers` fixtures carry a `notWritten` exception
  with `buildVariant: v1`. The Go plan's "9 `streaming`/`streaming-default`" are the 7 + 1 of those two fixtures plus
  `f14-jsonl-unconfigured` on `streaming-jsonl`. The Go v1 floor of 87 still needs the controller (Go plan, correction 3).
- **Two Go divergences, under all four editions:**
  - **`f14-acceptance-2`:** a client error with no class, whose message is A's text. Go's one exported error type is for
    a status.
  - **`f14-acceptance-4`:** `New` sends the body without `stream`.

## Update, 2026-11-28: the gate 463 preparation

- **Per-method request defaults are written.** A method's `default_request_options` timeout and retries go between the
  service's options and the call's: `option.WithRequestTimeout(<ms> * time.Millisecond)` and
  `option.WithMaxRetries(<n>)`. A call's own option beats them (ruling M2-Q45). H's requestconfig sends
  `X-Stainless-Timeout` from the timeout (H internal/requestconfig/requestconfig.go:164, 188-194@8dd4897).
  - No pinned Go SDK writes a configured method default, so where the line goes is UNCONFIRMED.
  - The `request defaults` `Unsupported/BehaviourNotWritten` Warning is no longer raised.
  - `timeouts/f12-acceptance-6` passes on both surfaces.
- **One Go divergence, under all four editions.** In `f18-acceptance-5-a`, `x-stainless-lang` is `go`
  (H internal/requestconfig/requestconfig.go:71@8dd4897).
- **One more `notWritten`, on both surfaces.** `client/f11-shared-header` has two schemes on one header. Re-setting
  the selected scheme, and ordering an alternative that names both, have no pinned source (task 458-P, concern 3).
- **Per-endpoint security.** An empty header credential (`WithAPIKey("")` or `WithBearerToken("")`) is left off an
  operation that does not select its scheme. A query key is read only once it is set.

## Update, 2026-11-28: acceptance 1 on v2, the evidence ceiling (M5 task 463, D105)

- **Acceptance 1, v2 surface, on Go 1.27.3: met at the evidence ceiling.** The gate is
  `test/e2e/m5-go-conformance.e2e.spec.ts`, test `f23-acceptance-1 (v2, 1.27.3)`, run with `--build-variant v2`. Of
  122 scenarios (121 when written; `f19-query-and-body` joined on its fixture's refusal on 2026-12-06, task 520-G
  count fix):

  | Outcome | Count |
  |---|---|
  | pass | 44 |
  | divergence | 14 |
  | notApplicable | 4 |
  | notWritten | 60 |
  | fail | 0 |

  - The floor is the evidence ceiling, `pass + divergence` = 58, not the planned 101 ([D105](../06-decisions/decision-log-phase-2.md)).
  - v1 and Go 1.22 are tasks 464 and 468.
- **The `notWritten` scenarios:**
  - the 11 webhook and 4 WebSocket scenarios (phase 3);
  - `f11-shared-header`;
  - the 41 pagination, serialisation and uploads scenarios on the nine fixtures refused on v2, re-owned to phase 3
    (D105; 40 when written, before `f19-query-and-body` joined). The task 463 evidence survey judged each fixture: every one holds a shape that no pinned Stainless Go SDK
    shows on v2.
    - The pins are v1 only: cursor_id (L), and the query list, object and date-time (K, L, O).
    - Offset, page_number, cursor_url, the form body and the multipart inline object have no pin at all.
    - 14 of the 40 are fixture casualties: their own method uses no refused shape. Each reason names the sibling
      method instead.
  - `f10-acceptance-5`, `f10-server-variable` and `f18-acceptance-5-b`, on both surfaces.
- **The writer now refuses three client behaviours, owned by phase 3.** Each is `Unsupported/NotYetWritten`, where
  before it was an `Unsupported/BehaviourNotWritten` Warning:
  - a client option's `default`;
  - a client option's `server_variable`;
  - `client_settings.omit_stainless_headers`.

  An option sent in a header with no default, and a non-first environment with a `{variable}`, stay Warnings.
- **A resource's `default_request_options.headers` are written.** Each is prepended as `option.WithHeader(<name>,
  <value>)` before the client's and the call's options, in the method's own prepended-options line when it has one
  (A betafile.go:54, 79, 95@80df704). A header a call sets wins. `f10-resource-headers` passes on both surfaces.
  - That A's header comes from a resource config key is UNCONFIRMED.
  - Prepended before `r.Options`, a header the client's options set would beat it, unlike D67's order. The client's
    default headers are not written yet.
- **Six more Go divergences**, pinned to H:
  - `f10-acceptance-2` and `f10-acceptance-4`: `NewClient` validates nothing (H client.go:34-61).
  - `f16-acceptance-1`, `f16-last-attempt`, `f16-acceptance-2` and `f16-message-forms`: one `apierror.Error` type and
    its message format (H apierror.go:17-37).

## Update, 2026-11-28: acceptance 1 on v1, the evidence ceiling (M5 task 464, D105 amendment)

- **Acceptance 1, v1 surface, on Go 1.27.3: met at the v1 evidence ceiling.** Same file, test
  `f23-acceptance-1 (v1, 1.27.3)`, run with `--build-variant v1`. Of 121 scenarios:

  | Outcome | Count |
  |---|---|
  | pass | 30 |
  | divergence | 11 |
  | notApplicable | 4 |
  | notWritten | 76 |
  | fail | 0 |

  - The floor is `pass + divergence` = 41, the v1 evidence ceiling in L, K and O ([D105](../06-decisions/decision-log-phase-2.md),
    its task 464 amendment).
- **The `notWritten` scenarios beyond v2's 59:**
  - the 14 streaming scenarios: no pinned v1 Go SDK streams (task 440);
  - `f18-acceptance-1`, `f18-acceptance-4` and `harness-smoke-1`: fixture casualties of `basic`'s `accounts.list`,
    whose `cursor_page` (a next-cursor field with `has_more`) no v1 pin shows whole.
- **The 40 pagination, serialisation and uploads scenarios** each carry a `buildVariant: v1` reason from the v1 survey.
  - On v1 the casualties are the 4 `serialisation-plain` scenarios on `items.count` and `items.retrieve`, and
    `f19-const-filled`. Each uploads scenario's own method is refused.
  - `f13-acceptance-5` is pinned on v1 (L `CursorPage`) and is refused only because v1 writes no page types or
    auto-pager yet. That is a writer gap, owned by follow-up 464-P (M5, F23). When 464-P lands, the v1 counts change.
- **The divergences** are v2's, less the three whose scenarios are notWritten on v1. Each scenario file now cites O as
  well as H.
- **The v1 refusal for paged methods names the real blocker, per scheme.** The old text named the query params
  struct, which v1 now writes.
  - L's forward `cursor_id` form: "…, a forward cursor_id page, whose page types and auto-pager v1 does not write yet
    (follow-up 464-P)", owned by F23 (M5).
  - Every other scheme: "…, a <kind> page in a form no pinned v1 Go SDK shows whole", owned by phase 3.
- **v1 name clashes are refused.** A v1 `client_name`, or its `New<Name>`, that clashes with a written root name is
  refused. So are the `Client` and service member clashes 450 refuses on v2 (`NameCollisionService.listV1Collisions`).

## Update, 2026-11-28: v1 pagination (M5 task 464-P, D105 amendment)

- **v1 writes three page forms**, each pinned whole ([part 10](../03-stainless-reference/go-output-observed-v1-10.md)):
  L's `cursor_id` page, K's top-level next-cursor page, and K's page with its cursor in `page_info`.
  - Each comes with its auto-pager, the paged method and `<Method>AutoPaging`.
  - The driver reads v1 raw JSON through `.JSON.RawJSON()`.
  - A Go test walks all three forms.
- **Acceptance 1 on v1 is now 31 pass, 11 divergence, 4 notApplicable, 75 notWritten, 0 fail.** `pass + divergence`
  is 42. `f13-acceptance-5` passes.
- **Every other v1 page form stays refused, owned by phase 3**, with a message naming the written forms. That
  includes `basic`'s next cursor with `has_more`.
- **UNCONFIRMED:** `api:"required"` taken from the pagination block's `required`, and the page and holder names.

## Update, 2026-12-05: acceptance 4 and the 1.22 matrix (M5b task 468)

- **Acceptance 4 is met on both surfaces** at `test/e2e/m5-go-checks.e2e.spec.ts`, test `f23-acceptance-4`. Each
  conformance fixture is staged as the conformance overlay does (`package_name: acme`, the driver's module path default,
  `enable_v2: true` for v2). Where `GoWriter.inspect` refuses nothing, the SDK is written and `go vet ./...` and
  `go build ./...` must exit 0 with an empty stderr, and `gofmt -s -l` must list no file.
  - 18 SDKs are written: `auth`, `auth-legacy`, `auth-oauth`, `browser`, `browser-dangerous-allow` and
    `client-core-static` on both surfaces; `basic` and the four streaming fixtures on v2; `pagination-single` on v1.
    Every other fixture is refused whole on that surface (the same refusals as the `notWritten` lists). The list is pinned,
    so a change to what the writer refuses shows in the test.
  - No generated Go needed a change: all 18 passed on the first run.
- **Acceptance 1 holds on Go 1.22.12 as well.** `GOTOOLCHAIN=go1.22.12` (`STAINLEX_MATRIX_GO`), read from the seeded
  toolchain module offline, runs `m5-go-conformance.e2e.spec.ts` for v2 then v1: 0 fail, and the same `notWritten`,
  `divergence`, `notApplicable` and `exceptedRows` lists as the 1.27.3 run, and the same pass counts (44 and 31). The
  test `f23-acceptance-1 (matrix)` runs it in its own Vitest process.
- **Design decision 7's fallback was not needed.** The v2 default `go` directive stays `1.22`: v2 builds on 1.22.12.


## Update, 2026-12-05: the README and `api.md` (M5b task 467)

The Go profile writes the README and `api.md` (`artefactSupport` now lists both), from the template in
[Go output observed, part 19](../03-stainless-reference/go-output-observed-v1-19.md).
- **README.** `GoReadmeService` writes the sections through the new optional `ILanguageProfile.renderReadmeSection`,
  so the artefacts package holds no Go text and the SDK's README examples are not rendered as calls (Go renders no
  params literal through the port). The plan is static, in H's, K's and O's order; the v2-only `requestUnions` and
  `responseUnions` return `null` on v1. Seven `ReadmeSectionKind` members were added.
- **`api.md`.** `GoApiMdService` writes `Params Types:` and `Response Types:` itself (`apiMdTypesLabel` is `null` for
  Go) and the method lines, from the writer's own naming and result services. `hasApiMdTitle` is `false`, as in all
  four pins. `GoServiceRenderer.toMethodArguments` is public so the line declares the arguments the method does.
- **Not written (UNCONFIRMED).** Code blocks that call an SDK method, the Usage program, the version pin, the
  Contributing and Development sections, the `$shared` api.md group, and a stream-only method's entry.

## Update, 2026-12-06: model names, unreached models and acceptance 3 (task 639 Go 4d)

Moved to [F23 dated notes](f23-go-notes.md) for the page budget: Go keeps a declared model's name beside a resource
class, leaves out a declared model no method reaches (D113), and the dated acceptance 3 note (closed under D108 and D113).

## Update, 2026-12-06: the generated tests, scripts and CI file (M5b task 466)

The Go writer now writes, after the runtime:
- **Package files.** `go.mod` (moved to `GoPackageFilesService`, the same bytes), no `go.sum`, the scripts
  `scripts/{bootstrap,format,lint,mock,test}` from O's, and `.github/workflows/ci.yml` from H's and O's
  ([part 21](../03-stainless-reference/go-output-observed-v1-21.md)) with no hosted job and stainlex's own triggers.
- **Tests.** One `<resource>_test.go` per written resource, `client_test.go` from the `readme.example_requests.default`
  example and `usage_test.go` from the `headline` one ([F35](f35-tests-and-mock-server-status.md)).
- **Divergence from H and A: scalar-only values.** A test fills only untagged scalar fields (and a v2 file). An enum, an
  object, a list or a union, which H and A fill in full (`H:instance_test.go:31-128@8dd4897`) and K writes in its usage
  test (union and map values, `K usage_test.go@4b86a0d`), is left out of the test with optional params, or skips the
  test when required, with `Test/ValueOmitted`. An endpoint test whose path argument has no value is left out with
  `Test/NotWritten`. Owner: F23 (M5), a Go type reader for request positions.
- **Dropped: the streaming client tests.** H's and A's `TestContextDeadlineStreaming` and
  `TestContextDeadlineStreamingWithRequestTimeout` (`H:client_test.go:246-351@8dd4897`) are not written, because no pin
  states which streaming method they call; a streaming SDK gets the Note `Test/NotWritten` at its first streaming method.
- **e2e.** `m5-go-generated-tests` runs `go test ./...` of `client-core-static` (the writer refuses `client-core` whole)
  against Prism on both surfaces.

## Update, 2026-12-06: acceptance 2, the structural checklists (M5b task 469)

The gate is `packages/targets/go/src/services/go-surface.acceptance.spec.ts`, describe `F23 acceptance 2`. It is retargeted
as M5 design §4 says: lithic-go and openai-go pin no spec and config to build from, so v2 is checked against hypeman-go
(H) and anthropic-go (A), and v1 against OneBusAway (O) and knock (K). Each SDK is built offline from its committed
config and pinned spec, whose SHA-256 is checked. Every checklist line is cited as `path:line@sha` and first checked
against the pin.
- **Five of six items hold on H (v2) and O (v1)**, each written whole with no refusal. `ListAutoPaging` is met through
  the synthetic pinned-shape tests (below):
  - **Package layout.** The written `.go` files are exactly the pin's, apart from `lib/` (custom code) and the runtime
    packages' own unit tests, which are listed one by one (11 for H, 5 for O). Those tests are owned by phase 3
    (controller ruling): they change neither the SDK's surface nor its behaviour ([F35](f35-tests-and-mock-server-status.md)). `go.mod` line 1 and the package
    clause match, and the v2 build writes `packages/param` while the v1 build writes `internal/param`.
  - **`NewClient`.** `DefaultClientOptions`, its `<PREFIX>_API_KEY` lookup and `NewClient` (H `client.go:34,39,57`,
    O `client.go:54,59,77`).
  - **`*Error`.** `type Error = apierror.Error`, and `DumpRequest` and `DumpResponse` in
    `internal/apierror/apierror.go`.
  - **`option.WithResponseInto`.** `option/requestoption.go:225`.
  - **Per-call options.** Every root-package file takes `opts ...option.RequestOption` exactly as often as the pin
    does (14 files for H, 30 for O).
- **`ListAutoPaging` is met through synthetic pinned-shape tests (fix round 1).** H and O have no paged method, so on
  them it is checked as absent: neither pin nor stainlex writes an auto-pager or `packages/pagination`. A (`model.go:89`)
  and K (`user.go:81`) show it but do not build here, so each has a synthetic API in its shape:
  - **v2, A's `models.list`.** A's `page` scheme, `after_id`, `before_id`, `limit` and an `anthropic-beta` header listing
    an open enum. The written `ListAutoPaging` and its body match A `model.go:89-90`, and
    `type PageAutoPager[T any] struct {` matches A `packages/pagination/pagination.go:95`.
  - **v1, K's `users.list`.** K's scheme name `entries_cursor` (K's config stainless.yml:346), with the cursor in
    `page_info`. The page type is named from the scheme, so the written `ListAutoPaging` and its body match K
    `user.go:81-82`, and `type EntriesCursorAutoPager[T any] struct {` matches K `packages/pagination/pagination.go:90`.
- **A is owned by phase 3 (D112, in the [phase 2 decision log](../06-decisions/decision-log-phase-2.md)).** The input is
  the brief's: `test/parity/anthropic-0.85.0/stainless.yml` on spec `04225437`, with the `go` block task 629 cited from
  A (in `compile.stainless.yml`, which sets `enable_v2: true`).
  - At `ffb2ba51` it refuses 39 shapes. D112's 91 are the full compile config's.
  - Even with `messages` and `beta` left out, `models.list` and `models.retrieve` are refused on their
    `anthropic-beta` header, so no reduced build writes the item.
  - A's cited lines are still checked against the pin.
- **K is not built: it has no pinned spec.** Its config matches its `config_hash`, but no spec revision reproduces its
  `openapi_spec_hash` (tier D, [reference SDKs v2](../03-stainless-reference/reference-sdks-v2.md) §4). This is an
  evidence gap, not a later-phase key, so D107 does not apply. Owner: phase 3, re-check on new evidence. K's cited
  lines are checked against the pin.

## Update, 2026-12-06: corrections after the M5b build (M5b task 471)

Moved to [F23 notes](f23-go-notes.md#update-2026-12-06-corrections-after-the-m5b-build-m5b-task-471) to keep this page under its budget.

## Update, 2026-12-06: the Go writer is shipped (task 520-G)

Moved to [F23 notes](f23-go-notes.md#update-2026-12-06-the-go-writer-is-shipped-task-520-g) to keep this page under its budget.
