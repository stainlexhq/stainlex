---
title: M10 CLI target design (v2), appendix — evidence, UNCONFIRMED rows, M18 obligations, seams, keys, conformance, proof
version: 2
status: draft 2026-12-24, companion to m10-cli-design-v2
milestone: M10
---

# M10 CLI target design (v2), appendix

This is the companion to the [M10 CLI design v2](m10-cli-design-v2.md). Stainlex is the open-source SDK generator
with the full functionality of Stainless and native `stainless.yml` migration. The pin keys C, L, M and S are defined
in the design's evidence table. Paths are relative to each pin's `test/reference/.cache/<pin>-source/`.

## A. Evidence register

| # | Shape | Citation |
|---|---|---|
| A.1 | Thin entry point; SDK error → stderr `METHOD "URL": status`, body via `--format-error`/`--transform-error`, exit 1 | C `cmd/courier/main.go:19-65` (43, 44-51, 34-39, 63) |
| A.2 | Autocomplete skips flag parsing | C `main.go:22-24,67-74` |
| A.3 | Framework and libraries | C/L/M `go.mod:7-18` (urfave/cli/v3 v3.3.2, cli-docs/v3 v3.0.0-alpha6, bubbletea v1.3.6); S `go.mod:5-24`, the newest (urfave v3.6.2, cli-docs v3.1.0, bubbletea v1.3.10, x/term v0.2.2, go-yaml v1.19.2), which is the seeded set (D202) |
| A.4 | Root command and global flags | C `pkg/cmd/cmd.go:26-85` |
| A.5 | Credential flag with env source | C `cmd.go:81-84`; L `cmd.go:83`; M `cmd.go:84`; S `cmd.go:91` |
| A.6 | `--environment` for multi-environment clients | M `cmd.go:86-89`, `cmdutil.go:46-51,77-79`; S `cmd.go:97-100` |
| A.7 | Colon-joined resource groups, `API RESOURCE` category | C `cmd.go:87-127` (`providers:catalog` at 121), `:491` |
| A.8 | `@manpages`, `__complete`, `@completion`, `generateManpages` | C `cmd.go:528-608` |
| A.9 | Leaf command definition: requestflag with path, body, query and inner flags | C `audience.go:17-138` |
| A.10 | Handler: client, positional fallback, flagOptions, empty params, raw body, ShowJSON | C `audience.go:140-229` (204 empty params) |
| A.11 | Runtime identical across pins (module path aside) | `diff` of C and L, 0 lines, for `internal/requestflag/requestflag.go`, `internal/jsonview/explorer.go`, `internal/autocomplete/autocomplete.go`, `internal/apiquery/query.go`, `internal/binaryparam/binary_param.go`; 4 lines (imports) for `pkg/cmd/cmdutil.go`, `flagoptions.go` |
| A.12 | S hand-written files (no banner on line 1, not in C/L/M) | `pkg/cmd/{authconfig,configwatcher,dev,init,lint,skills,versioncheck}.go`, `internal/mockstainless/*`, `internal/cmd/mock-server/main.go`, `pkg/cmd/skill/stl-cli/SKILL.md`. S `auth.go`, `mcp.go`, `workspace.go` carry the banner but have no C/L/M counterpart: treated as custom code |
| A.13 | M hand-written | `internal/auth/*`, `internal/updatecheck/*`, `internal/yamlcolor/*`, `scripts/install.sh`, `scripts/check-generated-edits` |
| A.14 | Paginated list: raw single page, else AutoPaging + ShowJSONIterator; `--max-items` | L `pkg/cmd/batch.go:135-138,236-288` |
| A.15 | Binary download `--output`/`-o`, writeBinaryResponse | M `pkg/cmd/invoice.go:331-334,587`; C `cmdutil.go:199` |
| A.16 | Multipart file param `FileInput`, `MultipartFormEncoded` | L `pkg/cmd/file.go:23-27,271` |
| A.17 | Formats list; auto→json; explore fallback and warning | C `cmdutil.go:30,365,388-422` |
| A.18 | Iterator display, pager threshold, `$PAGER` default `less` | C `cmdutil.go:433-525` (479), `:146-148`; `cmdutil_unix.go:95-97` |
| A.19 | Colour: `NO_COLOR` off, then `FORCE_COLOR`, then TTY | S `cmdutil.go:348-352`; C `cmdutil.go:301-312` |
| A.20 | Default request headers | C `cmdutil.go:41-58` |
| A.21 | Stdin YAML parse, apply to flags, flags win, required-flag message | C `flagoptions.go:342-401` (351, 358, 383, 401) |
| A.22 | `@file://`, `@data://`, `\@`, UTF-8 sniff, embed styles | C `flagoptions.go:39-50,183-205,296` |
| A.23 | `x-stainless-cli-data-alias` | C `flagoptions.go:611` |
| A.24 | Query array formats differ per API | C uses `ArrayQueryFormatComma` (190 sites), L `ArrayQueryFormatRepeat` (293) |
| A.25 | Requires the published SDK | S `go.mod:18`; L `go.mod:13`; M `go.mod:6`. Exception C `go.mod:48` + `README.md:21` |
| A.26 | Module path with major suffix; `go 1.25` | C `go.mod:1,3` |
| A.27 | Version constant with release-please marker | C `pkg/cmd/version.go:5` |
| A.28 | GoReleaser: hooks, builds, archives, snapshot, nfpms | C `.goreleaser.yml:1-80` (same in L, M, S save `maintainer`/`license` at 69-70) |
| A.29 | Homebrew cask, notarize gated on `isEnvSet` | S `.goreleaser.yml:81-111` (100) |
| A.30 | Publish workflow on `v*` tags; secrets passed | S `.github/workflows/publish-release.yml:9-38` |
| A.31 | CI: bootstrap, lint, snapshot goreleaser; hosted steps | C `.github/workflows/ci.yml:98-102,127-133`; hosted `:76-77,89-96,135-150` |
| A.32 | Release doctor | C `.github/workflows/release-doctor.yml:17-19` |
| A.33 | Scripts | C `scripts/bootstrap:22`, `build:11`, `run:10`, `test:13-18`, `link:10-17`, `lint:11`, `format:8` |
| A.34 | Mock-server test script | S `scripts/test:15-54` |
| A.35 | Generated tests: regular flags, inner flags, piping data | C `pkg/cmd/audience_test.go:12-60`; S `pkg/cmd/org_test.go:11-30`; mock URL C `internal/mocktest/mocktest.go:24-31` |
| A.36 | README sections | L `README.md:1-136` |
| A.37 | `.stats.yml` | C `.stats.yml:1` |
| A.38 | Repo naming `<x>-go` → `<x>-cli` | S, C, L, M `go.mod:1` beside A.25 |

## B. UNCONFIRMED rows

Each row is shown in the support matrix as UNCONFIRMED and recorded on F30.

| # | Item | Stainlex reading | Settled when |
|---|---|---|---|
| U-1 | `$client` methods as root leaves | Root leaf with the method's kebab name, same handler shape | A pin with a `$client` method |
| U-2 | Rendering of `default_format`, `default_json_get_format`, `default_error_format`, method `cli.format`, `cli.filter` | §3.5 of the design | A pin that sets one |
| U-3 | SSE streaming methods | One event per `jsonl` line via `<Method>Streaming` | A pin with a streaming method |
| U-4 | What disables generated mock tests (`t.Skip`, C `audience_test.go:13`) | Never skipped; tests run against F35 | Config reference evidence |
| U-5 | nfpm `maintainer` source | `organization.contact`, else empty (L `.goreleaser.yml:70` is empty) | Evidence of the key |
| U-6 | nfpm `license` | The repo licence SPDX id | as U-5 |
| U-7 | `binary_name` default when the repo is `x-cli` | The repo name (cli.md); every pin overrides it (UNCONFIRMED how) | A pin with no override |
| U-8 | `go_sdk_version` absent | The Go SDK's latest released version from its own repo's manifest (S6) | Config reference evidence |
| U-11 | A Stainless CLI over a v1 Go SDK | Supported (D201); a superset of parity | A pin over a v1 SDK |
| U-9 | Method-level `jsonl` | Accepted (F30 conflict ruling) | — |
| U-10 | Inner flags deeper than one level | One level only (A.9 shows one) | A pin with two |

## C. M18 obligations

1. **Refusal registry and support matrix.** `cliRefusalRegistry`
   (`packages/targets/cli/src/constants/cli-refusal-registry.constant.ts`) lists rows built with
   `listRegistryEntries`:
   - `method`: the three `CLI/Unsupported*` kinds as warn-and-omit rows;
   - `commandNameCollision`;
   - `goModuleUnresolved`;
   - U-1 to U-3 as UNCONFIRMED evidence rows;
   - the `testValue` rows.
   `tools/generate-support-matrix.mjs` picks up the directory through `createCliModule`. `--check` stays green
   (task 823).
2. **Diagnostics with `detail`.** Every CLI diagnostic gives one user sentence with the fix. The owner (F30), the
   evidence id and the config path go in `detail`, as in M18 H-9.
3. **`--skip-unsupported`.** Two parts:
   - the CLI's own unwritable shapes (a collision is not one: it is an Error with no skip) are skipped per method
     through `UnsupportedSkipService`, as for every target;
   - methods excluded for `go` cascade to `cli` (seam S5).
   Test: `it('leaves out the CLI command of a method the Go SDK skipped')`.
4. **Shared field order.** Flags are emitted in `schema-property-order.constant.ts` order
   (`packages/sdk-model/src/constants/`), the same order as the Go params struct. Test: `it('orders flags as the
   shared property order')`.
5. **R56.** `packages/targets/cli/package.json` has no `@stainlex/config` dependency, and `check-file-placement.mjs`
   enforces it.
6. **Deterministic, offline.**
   - No clock, no map iteration (sorted keys), LF line endings.
   - The determinism compare (`tools/compare-determinism.mjs`) runs on CLI fixtures.
   - Checks use the seeded `GOMODCACHE` with `GOPROXY=off`, and specs use no network.
7. **Hosted-name guard.** `tools/check-no-hosted-stainless.mjs --sdk-output` runs on every CLI fixture's output.
   - The writer never emits any identifier in M8 726's single `hostedIdentifiers` list (`pkg.stainless.com`,
     `stainless-sdks`, `api.stainless.com`, `stlmcp.com` and the rest); bare `stainless.com` stays allowed.
   - The pins' hosted CI steps and `upload-artifact.sh` are left out (design §2).
   - `X-Stainless-*` header names are wire behaviour, not hosts, and are allowed as for the Go SDK.

## D. Seams required from M8 v2

M8 v2 owns these. Each entry gives the proposed name, its fields, its path, and why the CLI needs it.

| # | Seam | Proposed interface and path | Fields | Why |
|---|---|---|---|---|
| S1 | CLI target model | `ICliTargetModel` (**M8 707**: resolves `productionRepo`, `repositorySlug` and `binaryName` with D209's rule, plus `isProductionRepoDerived` / `isBinaryNameDerived`; `publish` added by M10 820) in `packages/sdk-model/src/interfaces/i-cli-target-model.ts`; `ISdkModel.cliTarget: ICliTargetModel \| null` | `edition` (default `cli.2025-10-08`), `binaryName`, `productionRepo`, `repositorySlug` (resolved, R56), `defaultFormat`, `defaultJsonGetFormat`, `defaultErrorFormat` (`CliOutputFormat`), `goModulePathOverride`, `goSdkPackage`, `goSdkVersion`, `goLanguageVersion`, `publish` (`IRegistryPublishingModel`) | The target reads only the model |
| S2 | Method CLI model | `IMethodCliModel` (**M8 707**; `jsonl` via **M8 705** reusing `outputFormats`) in `packages/sdk-model/src/interfaces/i-method-cli-model.ts`; `IMethodModel.cli` (always present) | `isEnabled` (default true), `filter?`, `format?` (`CliOutputFormat`, `jsonl` included) | Per-method control (F30) |
| S3 | CLI data aliases on properties (**M8 707**) | `IPropertyModel.cliDataAliases: readonly string[]` | from `x-stainless-cli-data-alias` | A.23 |
| S4 | Dependency output path for checks (**M8 733**) | `ICheckConfigContext.resolveDependencyOutputPath(target: string): string` in `packages/writer-kit/src/interfaces/i-check-config-context.ts` | — | The check-only `go.work` (§4.4) |
| S5 | Dependency skip cascade (**M8 733**) | core applies `excludedTargets` containing a dependency (`targetDependencies`, `cli → go`) to the dependent's model copy before inspect; dependencies are written and skipped first | — | The CLI never calls a method the SDK left out |
| S6 | Dependency release (**M8 733** fills `version` in `build`; **M10 833** fills `goSumLines` in release mode) (2026-12-25, R35: `build` never reads the Go repo's release manifest, which G41 keeps out of the output; at build time `version` comes from `go_sdk_version` or the U-8 default, and M10 833 fills `version` and `goSumLines` at release.) | `ITargetWriterContext.dependencyReleases: ReadonlyMap<string, IDependencyRelease>`, where `IDependencyRelease { version: string; goSumLines: readonly string[] }`, read from the **Go repo's own** manifest and tag (separate repos, D200) | — | the `go_sdk_version` default (U-8) and the SDK's `go.sum` lines (P-2) |
| S7 | Conformance with a dependency SDK (**M8 722**) | `IConformanceDriver.dependencyTargets?: readonly string[]` in `packages/writer-kit/src/ports/conformance-driver.port.ts`; the harness writes each dependency under its own `sdkDirectoryName` with its overlay default, building it with that driver's variant of the same name | — | The CLI driver needs `sdk-go` beside `cli` |
| S8 | Cross-repo release order | after the Go SDK's tag, **M10 833** opens or refreshes the CLI repo's release PR with a `fix(deps)` bump of `go_sdk_version` and the S6 `go.sum` lines (R-1); never one PR across repos | — | A CLI release must require a published SDK, with a whole `go.sum` |
| S9 | Edition registry | `cli.2025-10-08` is already registered (`edition-registry.constant.ts:268`); no change, listed for reconciliation | — | — |

## E. Keys registered with M19

**New stainlex keys: none.** Every key the CLI reads is a Stainless key already in the schema
(`targets-config.schema.ts:235-253`, `resources-config.schema.ts:133-140`).

Requests to M19 (after the seam reconciliation, 2026-12-25):
- Method-level `jsonl` (U-9) and the derived `production_repo` and binary (D209) are withdrawn from M19: they are
  M8 705 and M8 707.
- Add importer table rows (design §7): Speakeasy `cliName`, `envVarPrefix` and `packageName`; Fern's CLI binary
  name.

## F. Conformance map

The CLI driver (`packages/targets/cli/conformance/main.go`) reads `input.json` and writes `report.json`. For each
scenario call it:
- maps `target` (`cards.list`) to argv through the writer's `cli-command-map.json`, and arguments to flags;
- sends the body as YAML on stdin;
- maps `client.env` to the process environment and `serverOrigin` to `--base-url`;
- runs `await` with `--format json` and `iterateAll` with `--format jsonl`.

A non-zero exit with an API error becomes an `IDriverError` of kind `status`, with the status code parsed from the
stderr line A.1. Connection failures are mapped from the SDK's error text.

**N/A by reason.** Each scenario that cannot be expressed gets a `notApplicable` exception with its reason, never a
blanket skip:
- **Call modes:** `pages`, `concurrent`, `abortAfterMs`, `withResponse`, `webSocketSession`.
- **Client options with no CLI flag or env:** `max_retries`, `timeout`, custom headers.
- **Method types:** webhook unwrap, WebSocket.

| Row | Through the CLI |
|---|---|
| client | Base URL, env and environment rows run; option-only rows N/A |
| authentication | Runs, with credentials via env and the flag; `concurrent` N/A |
| retries | Runs with default retries; the `max_retries` row N/A |
| timeouts | N/A (timeout option) |
| idempotency | Generated keys run; the request-option key N/A |
| pagination | `iterateAll` runs on both surfaces; `pages` N/A |
| streaming | SSE runs per U-3; WebSocket N/A |
| uploads | Multipart and binary bodies run; `downloadToFile` runs via `--output` (A.15) |
| errors | Status errors run; `abortAfterMs` N/A |
| webhooks | N/A (not an HTTP command) |
| escapeHatches | `withResponse` and request options N/A; undocumented-param rows run via stdin keys |
| serialisation | Runs |
| harness | Runs |

Build variants are `v1` (no options) and `v2` (`enable_v2: true`). Each builds the Go dependency with the same-named
Go variant (S7).

## G. Acceptance and proof — how "done and verified" is measured

| Criterion | Proof (task) |
|---|---|
| F30-1: `list --format jsonl` prints one object per line across pages | Scripted three-page server against the built binary, v1 and v2 (827). F30 note: F35's Prism is stateless, so pages are scripted |
| F30-2: `echo '{"name":"Jane"}' \| <bin> accounts create` sends that body | Scripted server asserts the JSON body (827) |
| F30-3: `files create --file @./a.png` uploads multipart | Scripted server asserts one part, its file name and bytes (827) |
| F30-4: `cli.enabled: false` gives no command and no help line | Writer golden plus the binary's `--help` (827) |
| F30-5: completion and man pages identical across two runs | `@completion` ×4 shells and `@manpages --text`, two builds, byte compare (813, 827) |
| Toolchain | `go build ./...`, `go vet ./...`, `go test ./...` pass on the generated CLI for **petstore-v3, Spotify and Honcho**, v1 and v2, through `build`'s target checks, offline (825) |
| Conformance | `pnpm conformance --target cli` green on every expressible scenario; each N/A reasoned (826) |
| Parity | Structural golden against the C, L and S layouts: same file set (minus hosted and hand-added files), same global flags, same goreleaser keys, S's workflow set (828). The 832 proof run fetches the pins first and fails if 828 skipped |
| M18 | Registry rows, matrix `--check`, `--skip-unsupported` cascade, property order, R56 placement, hosted guard, determinism (823, 824, 825) |
| Release | Publisher files asserted; `bin/check-release-environment` with fake env; action `release` mode on `LocalGitHost`; the cross-repo bump over two `LocalGitHost` repos (833); GoReleaser hooks run under `-mod=readonly` against a `GOPROXY=file://` SDK tag (834); no network (820–822, 833, 834) |
| Custom code | A hunk in `getDefaultRequestOptions` of the fixed `cmdutil.go` survives regeneration through F37 (835) |

The milestone is done when every row passes on the integration branch tip, `pnpm harness` is green, and
`python tools/verify-wiki.py` passes.
