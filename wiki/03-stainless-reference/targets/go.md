---
title: Go target
sources:
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/go/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/reference/editions/
  - https://www.stainless.com/docs/sdks/configure/client/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/docs/sdks/configure/custom-code/
  - https://www.stainless.com/docs/reference/diagnostics/
  - https://www.stainless.com/docs/openapi/extensions/
  - https://www.stainless.com/changelog/products/go
  - https://www.stainless.com/changelog/go-sdk-generator-v2
  - https://github.com/lithic-com/lithic-go
  - https://github.com/anthropics/anthropic-sdk-go
retrieved: 2026-10-28
---

# Go target

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records what the Stainless `go` target did, so stainlex's
[F23](../../02-spec/f23-go.md) can match it. The Go SDK is also the foundation of the
[Terraform](terraform.md) and [CLI](cli.md) targets.

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [GO] | https://www.stainless.com/docs/sdks/go/ |
| [R] | https://www.stainless.com/docs/reference/config/ (Go section) |
| [SCH] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (config JSON schema, Wayback capture of 2026-05-17; the live URL returns HTTP 522), retrieved 2026-10-28 |
| [E] | https://www.stainless.com/docs/reference/editions/ |
| [C] | https://www.stainless.com/docs/sdks/configure/client/ |
| [S] | https://www.stainless.com/docs/sdks/configure/streaming/ |
| [CC] | https://www.stainless.com/docs/sdks/configure/custom-code/ |
| [D] | https://www.stainless.com/docs/reference/diagnostics/ |
| [X] | https://www.stainless.com/docs/openapi/extensions/ |
| [CL] | https://www.stainless.com/changelog/products/go |
| [V2] | https://www.stainless.com/changelog/go-sdk-generator-v2 |
| [LG] | https://github.com/lithic-com/lithic-go (README) |
| [AG] | https://github.com/anthropics/anthropic-sdk-go (README) |
| [raw 02] | [raw evidence 02](../../99-method/raw/02-sdk-runtime-and-targets.md) |

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

---

## Maturity

- **Fully supported** (GA) [GO]. Showcase repos: cloudflare-go, orb-go, knock-go [GO].
- **Generator V2** released 2025-05-07: no more `F(...)` wrapper constructors, pointer-free JSON model
  using `omitzero`, struct-based unions with shared-field access and generated variant helpers [CL], [V2].
  V2 is not backwards compatible with V1 and is enabled per target (`options.enable_v2`) [R].
- **Default path/query parameters** via client options shipped 2025-03-17 [CL].
- The config reference mentions a "Go V3" that always applies `nullable_map_items` [R]; no docs page or
  changelog entry describes V3. **UNCONFIRMED.**

## Supported runtime versions

- Not stated by the docs [GO]. Observed: Go 1.22+ (lithic-go) [LG], Go 1.25+ (anthropic-sdk-go) [AG];
  raw 02 saw 1.22–1.26 [raw 02]. `options.go_language_version` pins it explicitly [R].
- Modules at v2.0.0+ must carry the `/vN` suffix in the module path; Stainless appends it automatically
  [GO], [R].

## Language-specific API shape

- **Client.** `NewClient(...)` taking functional options from an `option` package, e.g.
  `option.WithAPIKey` (defaults to the environment variable) and `option.WithEnvironmentSandbox()`; client
  opts surface as extra request options [C], [LG]. The struct name is configurable (`client_name`).
- **Method call shape.** `client.Resource.Method(ctx, params, ...option.RequestOption)`; `context` is the
  first argument; create methods are named `New` [C], [LG].
- **Params.** V2: plain values with `param.Opt[T]`, `omitzero`, `param.Null` [raw 02]; V1 (Lithic style):
  `F()`, `Null()`, `Raw()` wrappers [LG]. Params types carry a `Param` suffix unless
  `remove_params_suffix` (V2 only) [R]; `Go/AddedParamsSuffix` warns when a suffix is added [D].
- **Responses.** Each struct has a `.JSON` metadata field exposing per-field presence/validity and raw
  JSON, plus `ExtraFields` for unknown properties [LG], [raw 02].
- **Unions.** V2 structs with `AsAny()` and generated variant helpers [S], [V2];
  `union_property_getters` and `subtle_union_naming` tune them [R].
- **Enums.** Aliases by default; `x-stainless-nominal: true` makes a distinct named type (Go only) [X].
- **Errors.** A single `*Error` type (via `errors.As`) with status code, `DumpRequest()` and
  `DumpResponse()`; transport errors are returned unwrapped [LG].
- **Retries and timeouts.** 2 retries by default (`option.WithMaxRetries`); no default overall timeout —
  callers use `context` deadlines; `option.WithRequestTimeout` applies per attempt [LG].
- **Pagination.** `ListAutoPaging()` iterator (`Next`, `Current`, `Err`) and `List()` returning a page with
  `GetNextPage()` [LG].
- **Streaming.** A separate `...Streaming` method returning an iterator (`Next`, `Current`, `Err`) [S].
- **Raw responses.** `option.WithResponseInto(&resp)` [LG].
- **Undocumented requests.** `client.Get` / `client.Post`; `option.WithJSONSet`, `option.WithQuerySet` [LG].
- **Middleware and HTTP client.** `option.WithMiddleware` (applied left to right) and
  `option.WithHTTPClient` [LG], [raw 02].
- **File uploads.** `io.Reader` params plus a helper to set filename and content type [LG], [raw 02].
- **Custom code in staging repos.** Imports of the production module path are resolved with a `replace`
  directive in `go.mod` while the SDK lives in `stainless-sdks` [CC].
- Shared behaviour: [SDK runtime features](../sdk-runtime-features.md).

## Editions

| Edition | Change | Source |
|---|---|---|
| `go.2025-10-08` | Initial edition; used when the target has no `edition` | [GO] |
| `go.2026-2-3` | Listed in the config-reference enum only; content **UNCONFIRMED** | [R] |
| `go.2026-03-10` | Listed in the config-reference enum only; content **UNCONFIRMED** | [R] |
| `go.2026-04-15` | `options.nullable_map_items` defaults to true from this edition (the only documented effect) | [R] |

Note the irregular spelling `go.2026-2-3` exactly as it appears in [R]. The Go docs page, the editions
page and the Go changelog describe none of the three 2026 editions [GO], [E], [CL]. See
[editions](../editions.md).

## `targets.go` keys

Source for every row: [R], unless stated.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.go.package_name` | string (required) | — | Name of the root package holding the client, options and methods |
| `targets.go.edition` | `go.2026-04-15` \| `go.2026-03-10` \| `go.2026-2-3` \| `go.2025-10-08` \| string | oldest | Target edition |
| `targets.go.readme_title` | string | — | README heading |
| `targets.go.production_repo` | string \| null | — | Linked production repo, optional `#branch` |
| `targets.go.screencast` | string | — | README screencast URL |
| `targets.go.skip` | boolean | false | Skip this target |
| `targets.go.keep_files` | string[] | — | Paths codegen must not delete |
| `targets.go.publish.github.release_assets` | (string \| {`name`, `path`})[] | — | Extra GitHub Release files |
| `targets.go.publish.release.branch` | string | — | release-please target branch |
| `targets.go.publish.release.prerelease` | boolean | — | Mark releases as pre-releases |
| `targets.go.options.go_module_path_override` | string | `{repository.host}/{repository.full_name}` | Custom module import path (major suffix still appended) |
| `targets.go.options.option_package_name` | string | `option` [SCH] | Name of the internal `option` package |
| `targets.go.options.client_name` | string | `Client` (constructor `NewClient`) | Client struct name; constructor becomes `New<Name>` |
| `targets.go.options.go_language_version` | string | — | Go version written into the module |
| `targets.go.options.code_style` | `v2` \| `v2_migration` \| `v1` \| null | — | Undocumented style selector; meaning **UNCONFIRMED** |
| `targets.go.options.enable_v2` | boolean | false | Enable the V2 generator (docs also mention a `migration` value) |
| `targets.go.options.union_property_getters` | boolean | `true` [SCH] | Getters for nested union properties without switching on the variant |
| `targets.go.options.subtle_union_naming` | boolean | — | Drop the `-Union` suffix and `Of-` variant prefix (not recommended for large APIs) |
| `targets.go.options.remove_params_suffix` | boolean | — | Drop the `-Param` suffix (V2 only; models can then not be shared by params and responses) |
| `targets.go.options.path_param_encoding` | boolean | true (encoding on) | false stops automatic URI-encoding of path params |
| `targets.go.options.escape_html_in_json` | boolean | true | Mirror the standard library's HTML escaping in JSON |
| `targets.go.options.nullable_map_items` | boolean | true from `go.2026-04-15` | Pointer element types for nullable map/array items (V2 only) |
| `targets.go.options.back_compat_options_field_name` | boolean | `true` [SCH] | false makes the client/service `options` field private |

Notes:
- The Go docs page configures a `targets.go.module_path` key [GO], but the config reference has no such
  key (it has `package_name` and `options.go_module_path_override`) [R]. **UNCONFIRMED** whether
  `module_path` was accepted; stainlex should diagnose it rather than drop it ([P1](../../01-principles/principles.md)).
- `targets.go.publish` is optional and has no registry flag: Go has no package registry upload [R], [GO].
- Extension `x-stainless-go-rename-response-model` (on a schema) appears only in the diagnostics page,
  attached to a Go params-suffix diagnostic [D].

## Registry and secrets

- No registry and no secrets. Merging the release PR creates a `vX.Y.Z` git tag, GoReleaser builds the
  release, and the Go module proxy caches the module; pkg.go.dev indexing may need a manual request after
  the first release [GO].
- Released versions are immutable in the proxy; fixes ship as new patch versions [GO].
- Install failures usually mean a private repo, tags without the `v` prefix, or a module path that does
  not match the repo URL [GO].

Publishing mechanics shared by all targets: [repo and release](../repo-and-release.md).

## Stainlex owner

- [F23 Go target](../../02-spec/f23-go.md); consumers [F29 Terraform](../../02-spec/f29-terraform.md) and
  [F30 CLI](../../02-spec/f30-cli-target.md); publishing [F39](../../02-spec/f39-publishing.md).
- Keys: [config reference — targets](../config-reference-targets.md); editions: [editions](../editions.md);
  shared runtime: [SDK runtime features](../sdk-runtime-features.md).

## Open items

- **UNCONFIRMED:** content of `go.2026-2-3` and `go.2026-03-10`; the "Go V3" generator; `code_style`
  semantics; whether `enable_v2` accepted the string `migration` (comment says so, type says boolean);
  `targets.go.module_path`; the default minimum Go version.
