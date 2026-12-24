---
id: F23
title: Go target
status: built
area: target
phase: 2
depends_on: [F3, F10, F11, F12, F13, F14, F15, F16, F17, F18, F19, F20, F34, F35]
stainless_keys: [targets.go, targets.go.package_name, targets.go.module_path, targets.go.options.go_module_path_override, targets.go.options.option_package_name, targets.go.options.client_name, targets.go.options.go_language_version, targets.go.options.code_style, targets.go.options.enable_v2, targets.go.options.union_property_getters, targets.go.options.subtle_union_naming, targets.go.options.remove_params_suffix, targets.go.options.path_param_encoding, targets.go.options.escape_html_in_json, targets.go.options.nullable_map_items, targets.go.options.back_compat_options_field_name, x-stainless-go-rename-response-model, x-stainless-nominal]
open_in_later_phase:
  - criterion: Webhooks and WebSockets, client option `default` or `server_variable`, `omit_stainless_headers`, v1 SSE and JSON Lines
    owner: phase 3
    reason: re-check on new evidence (the F23 status note, 2026-11-28 (tasks 456 and 463))
  - criterion: `code_style` including `v2_migration`, `option_package_name`, `back_compat_options_field_name` and `nullable_map_items`
    owner: phase 3
    reason: re-check on new evidence (the F23 status note, follow-up 460-K, 2026-12-06)
  - criterion: NDJSON bodies, path-parameter escaping and digit-leading enum values
    owner: phase 3
    reason: re-check on new evidence (the F23 status note, 2026-11-28)
  - criterion: A scalar header parameter (refused, `Unsupported/NotYetWritten`)
    owner: phase 3
    reason: no pinned Go SDK shows one; the refusal stays by the user decision of 2026-12-06 (M7 close triage B-6, D116 and D119), and hypeman-go's regeneration 7 takes an optional query flag in its place (F46, 2026-12-08)
  - criterion: Acceptance 3, the wire-equality part on hypeman (check 3)
    owner: phase 3
    reason: re-check on new evidence (D108, 2026-12-06)
  - criterion: A top-level array response (refused); when written, return `m18-breaking-parity`'s SC 10b2 to the evaluation's array-of-strings response
    owner: phase 3
    reason: follow-up of M18 task 1360 (the F23 notes, 2026-12-23)
  - criterion: A response model that uses an unshared model (refused); when written, run `m18-breaking-parity`'s SC 10i3 with the go target
    owner: phase 3
    reason: follow-up of M18 task 1360 (the F23 notes, 2026-12-23)
---

# F23 — Go target

**Area: target · Phase 2 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless and reads an unchanged `stainless.yml`
natively. This feature is the Go target writer: it turns the SDK model into a Go module that uses functional options,
`context.Context` on every call, and iterators for pages and streams ([P4](../01-principles/principles.md)).
It is one of the three v1 SDK targets ([D3](../06-decisions/decision-log.md)), and the
[Terraform](f29-terraform.md) and [CLI](f30-cli-target.md) targets are built on its output.

**Must do**
- **Supported Go.** Emit the `go` directive from `options.go_language_version` when set. Stainless did
  not document a default on its Go page (**UNCONFIRMED**); lithic-go declares `go 1.22`, openai-go
  `go 1.26` under its own policy. Stainlex defaults to the version the migrated SDK already declares,
  and to `1.22` for a new SDK.
- **Module path.** `options.go_module_path_override` sets the module path; otherwise it is derived from
  the production repo URL. From major version 2 the `/vN` suffix is appended
  ([Go docs](https://www.stainless.com/docs/sdks/go/)). The Go docs' examples also show a
  `module_path` key that the config reference does not list (**UNCONFIRMED**). Stainlex accepts both;
  if both are set they must agree, otherwise it is the Error `Go/ModulePathConflict` naming both keys
  ([F4](f04-diagnostics.md)). Written (M5b task 443): `module_path`, else the override, else
  `github.com/<org>/<repo>` from `production_repo` (all four observed SDKs, no `/vN`; the `/vN` suffix is not
  added and stays UNCONFIRMED), per [Go output observed](../03-stainless-reference/go-output-observed-v1.md).
- **Two surface generations.** Stainless shipped a v1 and a v2 Go surface
  ([Go changelog](https://www.stainless.com/changelog/products/go)). Both must be reproducible exactly,
  because existing SDKs export one or the other:
  - **v1** (lithic-go): request fields wrapped as `param.Field[T]` set with `F()`, `Null[T]()`, `Raw[T]()`;
    response metadata via `.JSON.X.IsNull()` / `IsMissing()`.
  - **v2** (openai-go): optional fields as `param.Opt[T]` with `omitzero`; unions as structs with
    `OfX` fields and `AsAny()`; `.JSON.X.Valid()`.
  - `options.enable_v2` (default false) and `options.code_style` (`v1`, `v2_migration`, `v2`) select
    the generation. Their exact interaction is not documented; the mapping is inferred from the two
    baseline repos (**UNCONFIRMED**).
  - Written (M5b task 444, `SurfaceSelectionService`): `enable_v2: true` selects v2 and anything else, no option
    included, selects v1. The [config reference](../03-stainless-reference/config-reference-targets.md) (retrieved
    2026-11-10) states that `enable_v2` turns on the V2 generator with default `false`, and states no effect for
    `code_style` ("Undocumented; its meaning is UNCONFIRMED"), so `code_style` selects nothing and still reports
    `Config/NotYetHonoured`. The one rule on it is stainlex-only and a literal reading of the names: `enable_v2: true`
    with `code_style: v1`, or an explicit `enable_v2: false` with `code_style: v2`, is the Error
    `Go/ConflictingSurfaceOptions` ([F4](f04-diagnostics.md)). `code_style: v2_migration` and a string `enable_v2` select
    nothing and are `Unsupported/NotYetWritten`, as is the v1 surface until its writer lands.
- **Package layout**, matching lithic-go: a flat root package (`client.go`, `aliases.go`, `field.go`, one
  `<resource>.go` with `<resource>_test.go` per resource), plus `option/`, `internal/`, `shared/`,
  `packages/pagination/`, `lib/` (custom code) and `examples/`. The v2 surface adds
  `packages/{param,respjson,ssestream}`.
- **Other options** (all from the [config reference](https://www.stainless.com/docs/reference/config/)):
  - `option_package_name` renames the `option` package; `client_name` renames `Client` and `NewClient`.
  - `union_property_getters` adds getters on unions; `subtle_union_naming` drops the `Union` suffix and
    `Of` prefix.
  - `remove_params_suffix` (v2 only) drops `Params` from parameter type names.
  - `path_param_encoding` controls escaping of path parameters.
  - `escape_html_in_json` (default true) controls HTML escaping in encoded JSON.
  - `nullable_map_items` makes nullable map and array items pointers; it defaults to true from
    `go.2026-04-15` ([F3](f03-editions.md)).
  - `back_compat_options_field_name: false` makes the legacy options field private.
- **Editions.** Accept every documented Go edition string verbatim, including `go.2026-2-3`, which the
  config reference spells that way and which looks malformed. Stainlex does not normalise it. What
  `go.2026-2-3` and `go.2026-03-10` changed is **UNCONFIRMED**.
  Written (M5b task 444): all four are accepted verbatim; `go.2026-2-3` and `go.2026-03-10` raise
  `Config/UnverifiedEdition` and switch nothing on, so they behave as `go.2025-10-08`; `go.2026-04-15` raises it too (its
  other changes are UNCONFIRMED) and switches on `nullable_map_items` by default (`nullable_map_items: false` opts out),
  carried on the Go target model. No Go edition sets a default timeout.
- **Enum nominal types.** `x-stainless-nominal`, owned here and parsed by [F8](f08-openapi-extensions.md), makes an
  enum a distinct Go type.

**Runtime features in Go**

| Feature | How it surfaces |
|---|---|
| [F10](f10-client-and-environments.md) Client and environments | `NewClient(opts ...option.RequestOption)`; `option.WithEnvironmentSandbox()`; `option.WithBaseURL` and `<PREFIX>_BASE_URL` |
| [F11](f11-authentication.md) Authentication | `option.WithAPIKey(...)` and friends, read from environment variables by default |
| [F12](f12-retries-timeouts-idempotency.md) Retries, timeouts, idempotency | `option.WithMaxRetries`, `option.WithRequestTimeout` (per attempt); **no default timeout**, the `context` deadline governs |
| [F13](f13-pagination.md) Pagination | `iter := client.X.ListAutoPaging(ctx, p); for iter.Next() { iter.Current() }; iter.Err()`; `page.GetNextPage()` |
| [F14](f14-streaming-and-websockets.md) Streaming and WebSockets | `stream := client.X.NewStreaming(ctx, p)` with the same `Next/Current/Err` shape |
| [F15](f15-file-uploads.md) Uploads | `io.Reader`, plus a `File(reader, name, contentType)` helper |
| [F16](f16-errors.md) Errors | One `*Error` type (via `errors.As`) carrying `StatusCode`, `DumpRequest`, `DumpResponse`; transport errors returned as is |
| [F17](f17-webhooks.md) Webhooks | `client.Webhooks.Unwrap(body, header)` (or the configured names) |
| [F18](f18-escape-hatches.md) Escape hatches | `option.WithResponseInto`, `client.Get/Post`, `option.WithJSONSet`/`WithQuerySet`/`WithHeader`, `option.WithHTTPClient`, `option.WithMiddleware` (applied left to right) |
| [F19](f19-serialisation-and-presence.md) Serialisation | v1 `Null[T]()` / v2 `param.Null`; unknown response fields in `ExtraFields` |

**Stainless behaviour honoured**
- `package_name` (required) names the root package ([config reference](https://www.stainless.com/docs/reference/config/)).
- Every `options.*` key above, with its documented default.
- Go has no registry: merging the release PR creates a `vX.Y.Z` tag and the module proxy serves it
  ([Go docs](https://www.stainless.com/docs/sdks/go/)). Tagging is owned by
  [F38](f38-versioning-and-release.md).
- References: [Go target](../03-stainless-reference/targets/go.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).
- `x-stainless-go-rename-response-model` (on a schema) keeps a param-only model's previous Go name
  once the model also appears in responses. It is advised by the `Go/AddedParamsSuffix` Warning and
  documented only on the [diagnostics page](https://www.stainless.com/docs/reference/diagnostics/),
  so its exact semantics are **UNCONFIRMED** ([OpenAPI extensions](../03-stainless-reference/openapi-extensions.md)).

**Known divergences** — the [F20 divergence table](f20-target-contract.md) records two for Go:
- no default timeout (reproduced under every Stainless-defined Go edition, `go.2025-10-08` through
  `go.2026-04-15`);
- no dedicated 409 error type (a shape difference; the status is reachable on `*Error`).

**Out of scope**
- A "V3" Go generator, mentioned only inside one option's description in the config reference
  (**UNCONFIRMED** that it existed).

**Evidence**
- https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/go/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/changelog/products/go, retrieved 2026-10-28.
- https://github.com/lithic-com/lithic-go, retrieved 2026-10-28.
- https://github.com/openai/openai-go, retrieved 2026-10-28.
- Notes: [raw 06 §4](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 02 §2](../99-method/raw/02-sdk-runtime-and-targets.md).

**Acceptance**
1. The generated SDK passes the [F20](f20-target-contract.md) conformance suite in both the v1 and the
   v2 surface, on the declared Go version and the latest Go release.
2. **Public-surface parity, structural checklist:** with the v1 surface against lithic-go, and with the
   v2 surface against openai-go. The same package layout; `NewClient` with functional options reading
   `<PREFIX>_API_KEY`; the `*Error` type with `DumpRequest`/`DumpResponse`; `ListAutoPaging` iterators;
   `option.WithResponseInto`; per-call `option.*` arguments.
3. The output-parity check ([output parity](../04-migration/output-parity.md)) passes against the last
   Stainless build of a migrated Go SDK.
4. `go vet ./...` and `go build ./...` succeed with no warnings.
5. Setting `module_path` and `go_module_path_override` to different values fails with an Error naming
   both keys.

## Update, 2026-11-10: settled from the observed output

Source: the observed Go SDKs (A anthropic-sdk-go `80df704`, H hypeman-go `8dd4897`, K knock-go `4b86a0d`, O OneBusAway
go-sdk `f279718`), as recorded in [Go output observed](../03-stainless-reference/go-output-observed-v1.md), retrieved 2026-11-10. Only bannered files
(`internal/requestconfig`, `client.go`, `option/`), `go.mod` and `.stats.yml` are cited, plus the README where named.
The v1 fixed runtime is **not** used: K and O are different generator vintages, and only `internal/param` is shown
identical, so the rest of it is not admissible yet ([design §3.4](../07-implementation/phase-2/m4-design-v1.md)).
The text above is left as written; this section supersedes it where they differ.

**Settled**
- **v1 and v2 are told apart by shape only.** No `.stats.yml` or README in any of the four carries an edition or
  version key, and the `X-Stainless-*` headers are identical across editions (`go-output-observed-v1`, "What decides
  v1 against v2"). The tell is the shape: v1 is `param.Field[T]` from `internal/param` with no `packages/param`, and
  v2 is `param.Opt[T]` from `packages/param` and `packages/respjson`. The `/vN` suffix does not predict it (next
  item). The mapping from `options.enable_v2` and `options.code_style` to a shape is still not observed.
- **No default timeout.** The README says requests do not time out and points callers at a context
  (`K README.md:226-228@4b86a0d`). `option.WithRequestTimeout` applies per attempt and only when earlier than the
  context deadline. The `X-Stainless-Timeout` header is deleted when no timeout is set.
- **Retry values.** `MaxRetries` defaults to 2 (`K internal/requestconfig/requestconfig.go:162@4b86a0d`). A request
  is not retried when its body cannot be replayed. It is retried on a transport error, on `x-should-retry` true, and
  on 408, 409, 429 and 5xx, and `x-should-retry` false stops it
  (`A internal/requestconfig/requestconfig.go:247-270@80df704`). The delay is `Retry-After-Ms`, then `Retry-After`
  (seconds or an HTTP date), else `0.5 s * 2^n` capped at 8 s, minus a random jitter of up to a quarter
  (`A requestconfig.go:364-376@80df704`). `WithMaxRetries` panics below zero. The `Retry-After` cap is by vintage:
  K honours a value only in 0 to below one minute with `time.Sleep` (`K requestconfig.go:363@4b86a0d`), and O honours
  any value floored at 0 with a context-aware sleep and the body closed first
  (`O requestconfig.go:369-370@f279718`). A parity fixture pins the vintage it came from.
- **Module path.** None of the four has a `/vN` suffix, including A at v1.31.0, which is already the v2 surface
  (`A go.mod:1@80df704`; its changelog puts "migrate to v2" at 0.2.0-beta.1, `A CHANGELOG.md:727@80df704`). All four
  are `github.com/<org>/<repo>`. The docs' rule that `/vN` is appended from major version 2 is neither confirmed nor
  contradicted: no observed SDK is at v2.x. The rule above stays as the documented behaviour, labelled UNCONFIRMED
  by observation.
- **`go` directive per fixture.** K 1.21, O 1.22, A 1.23.0 with a `toolchain` line, H 1.24.0 (`go.mod` in each; page
  "Module and dependencies"). The values follow generator vintage or the SDK's own setting, so there is no single
  observed default. The "`1.22` for a new SDK" above is kept only as the stainlex choice, and the Stainless default
  stays UNCONFIRMED. A migrated SDK keeps the version it declares.
- **Query format is set per params struct, not by one default.** Each params struct's `URLQuery()` passes its own
  `apiquery.QuerySettings{ArrayFormat, NestedFormat}` to the encoder. Observed in each SDK's own root files (bannered):
  K brackets and brackets (`K message.go:1407-1409@4b86a0d`), O repeat and brackets
  (`O arrivalanddeparture.go:767-769@f279718`), H comma and brackets (`H build.go:305-307@8dd4897`). The observed
  page counts A as comma and brackets (7 uses); that was not re-read here. So Stainlex has no fixed Go default and
  takes the format per params struct. Which input drives it (the `stainless.yml` or the OpenAPI `style` and
  `explode`) is UNCONFIRMED.

**Still UNCONFIRMED**
1. The `enable_v2` and `code_style` to shape mapping (no config is in the evidence).
2. The Stainless default `go` directive for a new SDK, and what `go.2026-2-3` and `go.2026-03-10` change.
3. Whether `/vN` is appended at major version 2 (no v2.x module observed).
4. The newer template's 10-minute `ResponseHeaderTimeout` on a cloned default transport
   (`H default_http_client.go:7-30@8dd4897`, also in O). It is a bannerless file in a v2 and a v1 SDK, so its
   admissibility is not shown. It does not change "no default request timeout".
5. The v1 fixed runtime shape (`field.go`, `apijson`, `apiquery`, `apiform`, `testutil`): not identical across K and
   O, so no shape item is settled from a single SDK.
6. The v1 streaming shape (K and O have none), `remove_params_suffix` in Go, path-parameter escaping, and the
   pagination type naming rule.

## Update, 2026-11-12: `default_http_client.go` carries the banner

Item 4 above is corrected, and the text above is left as written. `default_http_client.go` opens with the generated-file
banner in H (`H default_http_client.go:1@8dd4897`) and in O at v1.16.0. It is therefore admitted under the banner rule,
not unshown. The 10-minute `ResponseHeaderTimeout` on a cloned default transport, and
`WithHTTPClient(defaultHTTPClient())` as the first client default (`H client.go:35@8dd4897`), are both observed v2
behaviour. A's older `client.go` lacks them, a vintage difference. The Go walking skeleton writes both (M4 task 326).
It still sets no default request timeout. The skeleton's per-file runtime evidence is in
[Go output observed, continued](../03-stainless-reference/go-output-observed-v1-2.md).

## Update, 2026-11-13: the common runtime (M5 task 445)

The Go target's common runtime (`packages/targets/go/runtime/common/`) is written fresh to H and O, which agree on
these lines ([Go output observed, part 3](../03-stainless-reference/go-output-observed-v1-3.md), update of 2026-11-13).
The text above is left as written.
- **Retries.** `MaxRetries` 2 (`H internal/requestconfig/requestconfig.go:173@8dd4897`; `O :170@f279718`). The delay is
  `Retry-After-Ms`, then `Retry-After` in seconds or as an HTTP date, used as it is and floored at 0, with **no upper
  bound** (`H :273-326, :363-366@8dd4897`). Without one, it is `0.5 s * 2^n` capped at 8 s, less a random jitter of up
  to a quarter (`H :369-377`). A request is retried on a transport error, on `x-should-retry: true`, and on 408, 409,
  429 and 5xx; `x-should-retry: false` stops it; a body that cannot be read again is never sent again (`H :246-271`).
- **Timeouts.** No default request timeout; `X-Stainless-Timeout` is deleted when none is set (`H :188-194`). The
  default client sets a 10-minute `ResponseHeaderTimeout` on a copy of the standard transport
  (`H default_http_client.go:7-30@8dd4897`, identical in O).
- **The `"window"` OS comparison** is reproduced as observed in A, H and O (`H :41@8dd4897`, `O :42@f279718`): on
  Windows, `X-Stainless-OS` is `Other:windows`. A Go unit test in the runtime tree pins it.
- **Where the files differ by surface** (`requestconfig.go`, `apierror.go`, `requestoption.go`, `aliases.go`), they
  are written to H's v2 shape, the only surface the writer emits yet. The v1 lines are task 453's.
- **Provenance** of every runtime file the writer ships is in
  `packages/targets/go/src/constants/go-runtime-provenance.constant.ts` (path, citation, admission clause), and
  `runtime-provenance.spec.ts` fails on a shipped file without an entry (review focus 5). The shipped files carry the
  Stainless banner where H has it and no provenance comment.

## Update, 2026-11-13: the v1 runtime (M5 task 453)

The v1 runtime (`packages/targets/go/runtime/v1/`) is written fresh to O's vintage: `field.go` (`F`, `Null`, `Raw`
and the typed helpers), `internal/param`, and the v1 `apijson`, `apiquery` and `apiform` codecs, with
`internal/apierror` in v1's own shape. The text above is left as written; the bullet on surface lines in the update
before this one is superseded as follows.
- **Layers by surface.** An SDK ships `runtime/common/` plus the layer of its surface, `v1/` or `v2/`. `apierror.go`
  moved from `common/` to `v2/`, because it differs throughout (`respjson` in v2, `errorJSON` in v1,
  `O internal/apierror/apierror.go:17-36@f279718`).
- **Surface lines in the common files** are template slots each surface fills: v2's `URLQuery` returns an error
  (`H internal/requestconfig/requestconfig.go:118-122@8dd4897`), v1's does not (`O :119@f279718`); v1 adds
  `UseDefaultParam` (`O :196-202`). O's `interface{}` in some signatures (`O :91, :229, :571`) stays `any`: the two
  are one type, and O itself spells `any` elsewhere (`O field.go:23@f279718`). On v1, `aliases.go` holds only `Error`
  (`O aliases.go:10@f279718`).
- **Behaviour admitted under ON-50**, kept as O has it: `EscapeSJSONKey` on extra-field keys and union discriminators,
  and the `indices` query format as `key[i]` (`O internal/apiquery/encoder.go:234-240@f279718`). The strict-mode guard
  before the lenient time layouts is O's (`O internal/apijson/decoder.go:617-619@f279718`), not L's.
- **Go 1.22.** The v1 `go.mod` declares `go 1.22`, and the runtime builds and vets under it with the installed Go
  1.27.3. A run on a real Go 1.22 toolchain waits for task 465's toolchain seed.

## Update, 2026-11-13: v1 types and params (M5 task 454)

On v1 each written top-level resource's file holds its declared models, then each method's params; its service is
task 455's. The per-shape evidence is on [Go output observed, part 4](../03-stainless-reference/go-output-observed-v1-4.md). What v1 writes:
- response structs with their `xxxJSON` metadata, params structs of `param.Field[T]` with `apijson.MarshalRoot`;
- string enums, inline or declared, with `IsKnown()`; digit-leading values take the v1 form of ON-50;
- response unions as interfaces registered with `apijson.RegisterUnion`, when at least one variant is a primitive
  carried by `shared.Union*` and the rest are declared object models; `shared/union.go` holds those types;
- the params form of a declared union of primitives, `…UnionParam`, and of a declared object model, `…Param`;
- `format: uuid` as a `string` and `format: date-time` as a `time.Time`, each with its `format` tag;
- fields required first, then optional, with `id` and `token` leading each group (UNCONFIRMED beyond the pins).

What v1 refuses (`Unsupported/NotYetWritten`): a union of objects only (L writes a flattened struct whose rule is
UNCONFIRMED), a discriminated union, an inline union in a method's params, a params field of a `shared`-package model,
anything nullable in params, `allOf` compositions (so no embedded field is written), and formats other than `uuid`
and `date-time`.

## Update, 2026-11-13: v1 services and client (M5 task 455)

The v1 surface is written whole, so `inspect` no longer refuses it as a shape. Each resource file now leads with its
service, a pointer `*XService` built by `NewXService`, and its methods in O's vintage: `slices.Concat` for the
options, an empty path argument refused, `return res, err`. `client.go` is shared by both surfaces; on v1 its
`Client` holds pointer services and `NewClient` returns `*Client`. A method's response is written when it is an
object model, a list of them or a string; any other is refused. The evidence is on
[Go output observed, part 4](../03-stainless-reference/go-output-observed-v1-4.md#the-v1-services-and-client-task-455).

- **The options idiom.** The plan named K's `append(r.Options[:], opts...)`. O and L, the vintage reproduced, use
  `slices.Concat`, so that is what is written; K's form is a vintage difference.
- **One renderer for both surfaces** (fix round 1, 2026-11-14). The service and its methods are the same text on v1
  and v2 but for the pointer and each surface's result-type rule, so one renderer writes both.
- **`retrieve` is `Get`** on both surfaces (O agency.go:37-38, H device.go:50, L card.go:64), as `create` is `New`.
- **Excluded, read-only and write-only properties.** On both surfaces, a response struct drops write-only
  properties, a params form drops read-only ones, and a property or body field Go skips is dropped everywhere.
- **`Go/NameNotAllowed`.** On v1, `inspect` lists it for an enum value no pin names, next to the refused shape.
  *Corrected 2026-11-22 (task 460):* it reaches the collector as a Note, on both surfaces ([status notes](f23-go-status.md)).
- **Conformance.** `client/f10-acceptance-1-a` is replayed as a Go test against the v1 SDK. The conformance driver
  builds v2 only until task 461 gives it a v1 build variant.

## Update, 2026-11-14: the vendored `encoding/json` (M5 task 447)

The v2 runtime's `internal/encoding/json` is now Go 1.24.0's own source (design decision 11). `tools/vendor-go-json.mjs`
copies it from the seeded toolchain module, applies stainlex's edits and copies Go's `LICENSE` beside it. It records
each file's upstream and shipped SHA-256 in `packages/targets/go/vendor-manifest.json`, which never ships. The
evidence is in [Go output observed, part 3](../03-stainless-reference/go-output-observed-v1-3.md#the-go-licence).

- **The edits sit at H's `SHIM()` and `EDIT` points, and are written fresh** (G20, ON-56). They keep the names and
  signatures the v2 runtime calls: `Marshal(v, ...Option)`, `WithSkipCompaction`, `TimeLayout`, `TimeMarshaler` and
  `sentinel.NewNullSentinel`.
  - The overflow checks Go 1.22 lacks go through `shims`.
  - A `format` tag picks a time field's layout.
  - The sentinel null map or slice encodes as `null`.
  - Skip-compaction copies a `Marshaler`'s output as it is.
  - `RawMessage` is removed, as in H.
  - `omitzero` needs no edit: it is Go 1.24.0's own.
- **The package builds, vets and passes its shim tests on Go 1.22.12**, offline, from the seeded toolchain.
- **Differences from H, all permitted.**
  - The base is the 1.24.0 release, not H's pre-release, so the release's doc text and its `isEmptyValue` case are
    kept.
  - H's `TypeFor` and `AppendEncode` shims are not written, because Go 1.22 has both.
  - `WithSkipCompaction(false)` turns skip-compaction off. H's sets it on whatever the argument. No observed caller
    passes `false`.
  - A `TimeMarshaler` whose output is not valid JSON fails with a `MarshalerError`. H drops the error.
  - The skip-compaction branch lives in `opt.go`, so `indent.go` is Go's file unchanged. H edits `appendCompact`.

## Update, 2026-11-14: v2 response structs, unions and enums (M5 task 448)

The per-shape evidence and its censuses are on
[Go output observed, part 5](../03-stainless-reference/go-output-observed-v1-5.md). On v2, each written top-level
resource's file holds its service, then its declared models in model order, then each method's params. Every v2 SDK
also ships `shared/constant/constants.go`. What v2 writes:
- **Response structs.** Fields are required first, then optional, with `id` and `token` leading each group. v2 and
  v1 share this order. Tags are `api:"required"`, else `api:"nullable"`. Each struct has its `JSON` metadata,
  `RawJSON` and `UnmarshalJSON`.
- **String constants** as `constant.<Name>` fields with a `default` tag. `shared/constant` holds each constant once.
- **String enums**, inline (`<Model><Property>`) or declared, as typed string constants with no `IsKnown`. An enum
  field's doc lists its values.
- **Flattened response unions** ending `Union`, for discriminated unions of declared object models used only in
  responses: `AsAny`, `As<Variant>`, `RawJSON` and `UnmarshalJSON`, with no registration.
- **`ToParam` on a model used on both sides**, with its params form `<Model>Param`, when that form holds only
  primitives and other params forms. A method's params field of such a model is written too.

Params structs put their optional `param.Opt` fields before their optional model fields, as all 11 H structs that
mix them do (fix round 1, 2026-11-14).

What v2 refuses (`Unsupported/NotYetWritten`):
- any name the SDK would declare twice in one scope (one check over every emitted identifier);
- undiscriminated unions, unions with a primitive variant, and unions used in requests;
- a params form with enums, unions or constants (*2026-11-16:* 449 writes all but unions, [part 6](../03-stainless-reference/go-output-observed-v1-6.md));
- non-string or digit-leading constants;
- arrays of enums or of inline unions (*2026-11-22:* 450-E writes open enums as an alias plus constants, a required field of one and a header list of one, [part 6](../03-stainless-reference/go-output-observed-v1-6.md));
- an enum or union as a whole method response.

The 447 review's minors are done:
- Go tests now cover the `TimeMarshaler` hook and its `MarshalerError`, `WithSkipCompaction(false)`, and map-key
  overflow.
- The provenance entries for `indent.go` and `shims/shims.go` carry a note.

Later dated notes: [Go target v2 runtime notes](f23-go-v2-runtime.md).

**Note, 2026-12-04 (M7 task 635).** The Go writer has no `checkCommands` yet. The parity proof's preview build refuses any `go`/`gofmt` it starts (`test/parity/preview-build-pipeline.ts`), so when this page adds them, first route them through the seeded offline Go environment (`tools/seeds/go-environment.json`, `GOENV=off`).

## Update, 2026-12-16: `go.sum` is written (M18 task 1304, decision H-21)

M5 design decision 10 ("no lock files", so no `go.sum`, because resolving needs the network) is superseded for Go. The writer now emits a constant `go.sum` (`goModuleSums`), the ten lines the pinned SDKs commit for the same four requirements (`H:go.sum@8dd4897`, the `tidwall` lines), so `go build` works with no network and no `go mod tidy` (`GOFLAGS=-mod=readonly`). `scripts/bootstrap` still runs `go mod tidy -e`. A requirement bump without its sums fails the constant's spec.

**Notes of 2026-12-23** (M18 tasks 1332 and 1336, a map response and offset pagination): [F23 notes](f23-go-notes.md).

---

**Depends on:** [F3](f03-editions.md), [F10](f10-client-and-environments.md),
[F11](f11-authentication.md), [F12](f12-retries-timeouts-idempotency.md), [F13](f13-pagination.md),
[F14](f14-streaming-and-websockets.md), [F15](f15-file-uploads.md), [F16](f16-errors.md),
[F17](f17-webhooks.md), [F18](f18-escape-hatches.md), [F19](f19-serialisation-and-presence.md),
[F20](f20-target-contract.md), [F34](f34-readme-and-repo-scaffolding.md),
[F35](f35-tests-and-mock-server.md)
**Applies:** [P1, P2, P4, P7, P9](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**Status note (2026-12-08, M7 close, [D116](../06-decisions/decision-log-phase-2-close.md)): `built`.** By the user's decision of 2026-12-06 (triage B-3), the writer gaps no pinned Go SDK shows are owned by phase 3, and task 520-G has shipped the Go writer, so F23 is `built`. Two owners from the regenerations: an operation's `deprecated: true` writes no method deprecation (`Unsupported/BehaviourNotWritten`), and the scalar header parameter stays refused. Both are entries under `open_in_later_phase`. Owners for the 520-G items are in [F23 notes](f23-go-notes.md).

**Update (2026-12-23, M18 task 1339).** A deprecated method, request field and response field is written under a `Deprecated: <message>` paragraph, as lithic-go writes it (L `card.go:160-168`, `account.go:150-156@0.116.0`; the message is the `go` entry, else the default, and `deprecated` without one reads `deprecated`), so the method warning is gone; a deprecated resource still raises `Unsupported/BehaviourNotWritten`. UNCONFIRMED: where the paragraph sits beside an enum's `Any of` line, and a deprecated model's comment. The README's code blocks that call an SDK method are written from the `readme.example_requests` slot each section reads (Usage `headline`, then `default`; RequestOptions `default`; Pagination `pagination`; Errors, Timeouts, Retries and Accessing raw response data their own slot, then `default`), in the shapes of L, K and H. UNCONFIRMED: which slot each section reads, the result variable, the pagination item variable, and the client's environment line (L `README.md:57-58`), which is left out. A block whose slot is not set, names a method the README cannot call or gives a value the writer cannot write is left out with the Note `Unsupported/ReadmeBlockOmitted`.

**Update (2026-12-23, M18 task 1340).** The repository files: `SECURITY.md` and `CODEOWNERS` are written by the shared organisation-files writer from `organization.security_*` and `codeflow.code_owners` (nothing invented), and `CONTRIBUTING.md` by `ILanguageProfile.renderContributingGuide`, from the scripts the writer writes and `lib/`. UNCONFIRMED: no pinned Go repository holds any of the four files (the pins list only go files, `README.md`, `api.md`, `go.mod`, `.stats.yml`, `scripts/*`, workflows and release-please files); the guide's prose and headings are stainlex's own, and only the README's `./CONTRIBUTING.md` link (L `README.md:446-448`, K `:399-401`, H `:515-517`) is pinned. The README ends with the Contributing section linking `./CONTRIBUTING.md` (L `README.md:446-448@0.116.0`, K `:399-401`, H `:515-517`). `MIGRATION.md` is not written for Go: it is triggered only by `targets.typescript.options.node_migration`, `code_style: v2_migration` is refused, and no pin shows one; the support matrix (task 1370) says so.

**Update (2026-12-23, M18 task 1368).** Struct fields follow the SDK model's order ([F7](f07-models-and-naming.md) update of that date), through the shared `orderSchemaFields` that replaced `orderGoFields` (same rule, `id` and `token` leading); under `settings.sort_schema_properties: false` structs keep spec order, with no required-first split (UNCONFIRMED: no Go pin sets the key). Params structs keep their runs (`param.Opt` first, constants and headers last). Struct field order is not part of the call surface (fields are set by name), so it is not a breaking change.

**Update (2026-12-24, M18 task 1421, ruling R37).** An unknown value (a schema with no type, `additionalProperties: true`) is written as `any` on v2 and `interface{}` on v1: as a response field (`Input any`, A `betamessage.go:4108@80df704`; `Amounts interface{}`, L `accountactivity.go:144@008aeaf`), as a map's values (`Schema map[string]any`, OG `shared/shared.go:899@a157b3db`; `Result map[string]interface{}`, K `integrationcensus.go:46@4b86a0d`), as a list's items, and as a JSON body field (`Input any` with `omitzero`, A `betamessage.go:4135`, `7538`; `param.Field[interface{}]`, K `recipientchanneldata.go:183`, `integrationcensus.go:75`). UNCONFIRMED: a whole untyped `{}` response, `res *any` / `res *interface{}` (no pin returns one; written by analogy with the pinned unknown field, as R37 rules, and Python's `cast_to=object`); a list of unknown values (`[]any`, `[]interface{}`), composed from the pinned field and list rules. Refused (no pin): an unknown value in the query string or a multipart body, and a nullable one in v2 params.

**Update (2026-12-24, M18 task 1422, ruling R37).** In a v2 JSON body a nullable list or map is the plain slice or map, `omitzero`, set to null with `param.NullSlice` / `param.NullMap` (H `packages/param/null.go:5-19@0.21.0`); null is sent in a JSON body only, so in the query string a nullable list or map stays refused (ruling R49); a map of a declared model's params form is task 1425's `map[string]<Model>Param` (`toFormMapType`) in a JSON body; and a `date-time` in the query string is `time.Time` (`param.Opt[time.Time]` when optional or nullable), tagged `query:"…" format:"date-time" json:"-"`, v1's query field (O `arrivalanddeparture.go:779@f279718`) in v2's form. UNCONFIRMED: no v2 pin pairs a nullable spec list or map with its params field, a nullable map of a params form, or a `time.Time` query field. Lists and maps move to `ParamContainerTypeService`.

**Update (2026-12-24, M18 task 1423, ruling R37).** In a v2 response a nullable inline object (a nullable `$ref` to a schema no model declares, as Honcho's `SessionSummaries.short_summary`) is its struct `<Owner><Field>` (`Logprobs ChatCompletionChunkChoiceLogprobs`, OG `chatcompletion.go:665, 794@a157b3db`, tagged there in its era's `json:"…,nullable"`) tagged `api:"nullable"`, as a nullable struct field is today (`GPU GPUResourceStatus`, H `resource.go:358@8dd4897`), UNCONFIRMED: no pin tags a nullable inline object `api:"nullable"` (ruling R48); v1 already wrote it. A map of inline objects, nullable or not, is `map[string]<Owner><Singular>` on both surfaces, named as a list's items: v2's params map (H `instance.go:1444@8dd4897`) and K's nullable v1 map of objects (`Categories map[string]PreferenceSetCategoriesUnion`, K `recipientpreference.go:43@4b86a0d`) in a response, UNCONFIRMED. The v1 nullable tag is `api:"nullable"` (`LastKnownLocation ArrivalAndDepartureGetResponseDataEntryTripStatusLastKnownLocation`, O `arrivalanddeparture.go:281@f279718`); K's `json:"…,nullable"` is the older form. A list or map of nullable inline objects stays refused, and so does a whole nullable response object (no pin and no Honcho method answers with one; ruling R49).

**Update (2026-12-24, M18 tasks 1431 and 1434).** Go v1 shared models used in requests and page items from an undeclared object: see [F23 notes](f23-go-notes.md).