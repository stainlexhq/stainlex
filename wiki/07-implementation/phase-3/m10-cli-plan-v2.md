---
title: M10 CLI target plan (v2) — constraints, lanes, task index and tasks 790–811
version: 2
status: draft 2026-12-24; written for rulings D200–D209 (delegated overnight), pending the maintainer's review
milestone: M10
---

# M10 CLI target plan (v2)

> **For agentic workers:** use superpowers:subagent-driven-development. Each task's brief is its section below or
> on [tasks 2](m10-cli-plan-tasks-2-v2.md). Read the [M10 CLI design v2](m10-cli-design-v2.md) and its
> [appendix](m10-cli-design-appendix-v2.md) once for context. A brief cites a design section and does not restate it.

**Goal.** Ship `targets.cli`, the Go CLI that wraps the Go SDK, at Stainless parity. Stainlex is the open-source SDK
generator with the full functionality of Stainless and native `stainless.yml` migration. Parity means the layout,
framework, flags, formats and release files that the four pinned Stainless CLIs show. M10 is done when:
- `go build`, `go vet` and `go test` pass on the generated CLI for petstore-v3, Spotify and Honcho, on the v1 and
  v2 Go surfaces;
- the CLI conformance driver is green on every expressible scenario;
- F30 acceptance 1–5 hold.

**Spec.** [F30](../../02-spec/f30-cli-target.md), [F23](../../02-spec/f23-go.md),
[F20](../../02-spec/f20-target-contract.md), [F34](../../02-spec/f34-readme-and-repo-scaffolding.md),
[F35](../../02-spec/f35-tests-and-mock-server.md), [F38](../../02-spec/f38-versioning-and-release.md),
[F39](../../02-spec/f39-publishing.md). **Decisions:**
[decision log, M10](../../06-decisions/decision-log-phase-3-m10-v1.md) D200–D209.

**Cross-milestone dependencies.** M10 depends on M8 v2 only through the seams in design appendix §D (S1–S8), and on
M19 only through §E. After the seam reconciliation (2026-12-25), dependencies name M8 tasks: S1–S3 → 707 (scaffold 713), S4–S6 → 733, S7 → 722; S8 is owned here by 833.

**Branches.** Work on an integration branch from `develop`, which the controller names. Lanes stack on it in
`C:/AtoaWorkspace/stainlex/worktrees/<lane>`. Check that a lane is free first.

## Global constraints

- **Phase 2 engineering standards hold** ([code conventions](../conventions/code-conventions-v1.md),
  [naming conventions](../conventions/naming-conventions-v1.md)):
  - file and function limits;
  - ports, not globals;
  - `I`-prefixed interfaces in `interfaces/`;
  - typed exceptions;
  - no `eslint-disable`;
  - detailed JSDoc.
- **Evidence.**
  - Every generated shape cites a pin (appendix §A) in its JSDoc, or is a U-row (§B) marked UNCONFIRMED in code,
    on F30 and in the support matrix.
  - Never invent a Stainless key, default or diagnostic. The two new diagnostics are stainlex-owned (`CLI/…`, not
    `CLI/…`).
- **Runtime is written fresh** (M5 standing rule). The files under `packages/targets/cli/runtime/` reproduce the
  pins' behaviour and paths, but no pin file is copied or pasted. Each runtime file carries a provenance header naming
  the appendix §A row it follows. Go tests sit beside the runtime files.
  - **Note (2026-12-25, M10 lane B review, R37, binding):** replaces the provenance-header rule above. Shipped runtime files
    carry no provenance header and name no pinned repository; the citations live in `cli-runtime-provenance.constant.ts`
    (803). Whoever writes runtime Go (796–801) works from the design, the tests and the behaviour contract, with the
    pins' Go sources closed. 798 passes the API's credential header and query names to the debug middleware.
- **R56.** `@stainlex/target-cli` depends on `@stainlex/sdk-model`, `@stainlex/writer-kit` and
  `@stainlex/target-go/naming` only.
- **P3.** Goldens and the determinism compare run on every lane tip. `go.sum` lines are constants. No clock.
- **P8.**
  - No network in a spec.
  - Go checks run on the seeded `GOMODCACHE` with `GOPROXY=off`.
  - No `stainless-sdks`, `pkg.stainless.com` or `STAINLESS_API_KEY` in source or output.
- **No regression.** Every existing Go golden, parity and conformance spec passes unchanged. The Go writer's output is
  byte-identical before and after M8 711.
- **Process specs** (`*.process.spec.ts`) that run `go` are heavy. Keep at most 5 heavy lanes at once.

## Review focus

Each failure mode is pinned by a named test. A reviewer checks the test exists and fails without the fix.
1. **The CLI calls a name the SDK does not have.** `it('compiles against the v1 and the v2 Go SDK of one spec')`
   (806).
2. **A body flag goes to the wrong location.** `it('routes path, query, header and body flags to their locations')`
   (807).
3. **Stdin and flags merge wrongly.** `it('lets a flag win over the same stdin key')` (798).
4. **The pager or explorer opens off a terminal.** `it('prints plain JSON when stdout is not a terminal')` (799).
5. **The CLI keeps a method the SDK skipped.** `it('leaves out the CLI command of a method the Go SDK skipped')`
   (812).
6. **Man pages or completions drift between runs.** `it('writes byte-identical man pages and completions twice')`
   (813).
7. **A hosted Stainless name leaks.** `check-no-hosted-stainless --sdk-output` on every CLI fixture (824).
8. **Flags leave the shared order.** `it('orders flags as the shared property order')` (807).
9. **A refusal has no matrix row.** `generate-support-matrix --check` (823).

---

## Task index

| Task | Title | Size | Lane | Depends on |
|---|---|---|---|---|
| 790 | Deleted: see M8 713 | — | — | — |
| 791 | Deleted: see M8 711 | — | — | — |
| 792 | Seed the CLI's Go modules and their `go.sum` constants | M | B | — |
| 793 | `CliShapeFinder`, fills the refusal registry, three `CLI/` diagnostics | M | A | M8 713 |
| 794 | `CliCommandTreeService`: groups, leaves, order, collisions | M | A | M8 711, 713 |
| 795 | `CliModuleIdentityService`: repo, module path, SDK requirement, `go` directive | S | A | M8 707, 711, 733 |
| 796 | Runtime `internal/requestflag` | L | C | 792 |
| 797 | Runtime `internal/apiquery`, `apiform`, `binaryparam`, `debugmiddleware` | M | D | 792 |
| 798 | Runtime `pkg/cmd/flagoptions.go` | L | E | 796, 797 |
| 799 | Runtime `pkg/cmd/cmdutil*.go` | L | F | 792 |
| 800 | Runtime `internal/jsonview` | L | G | 792 |
| 801 | Runtime `internal/autocomplete` and `pkg/cmd/suggest.go` | M | D | 797 |
| 802 | Runtime `internal/mocktest` | S | D | 801 |
| 803 | `CliRuntimeFilesService` and runtime provenance | S | C | 796 |
| 804 | `cmd.go` renderer | M | A | 794, 795 |
| 805 | `main.go` and `version.go` renderer | S | A | 804 |
| 806 | Resource file renderer: handlers per method kind, both surfaces | L | H | 794, 807 |
| 807 | `CliFlagMapper`: parameters to request flags | M | H | 794, M8 707 |
| 808 | Format defaults and method `cli.filter` / `cli.format` | S | H | 806, M8 705, 707 |
| 809 | Generated tests renderer | M | H | 806 |
| 810 | `CliPackageFilesService`: `go.mod`, `go.sum`, `scripts/*`, `.stats.yml` | M | B | 792, 795 |
| 811 | `CliLanguageProfile` and the F34 artefacts | M | I | M8 713 |
| 812–835 | On [tasks 2](m10-cli-plan-tasks-2-v2.md) | — | — | — |

**Count by size (792–835, 44 tasks after the seam reconciliation):** 7 L, 22 M, 15 S.

**Critical path:** M8 707, 711, 713 → 794 → 807 → 806 → 816 → 815 → 825 → 827 → 831 → 832. Runtime lanes 796 →
798 and 799 feed 816 in parallel and must land before it.

## Lanes

At most 12 lanes, and at most 5 heavy at once. Heavy means the lane runs `go` in a process spec.

| Lane | Tasks, in order | Heavy | Starts after |
|---|---|---|---|
| A foundation | 793, 794, 795, 804, 805 | no | M8 707, 711, 713 |
| B Go plumbing | 792, 810 | 792 yes | — / 795 |
| C requestflag | 796, 803 | yes | 792 |
| D small runtime | 797, 801, 802 | yes | 792 |
| E flagoptions | 798 | yes | 796, 797 |
| F cmdutil | 799 | yes | 792 |
| G explorer | 800 | yes (starts once C or D finishes, to stay at 5 heavy) | 792 |
| H commands | 807, 806, 808, 809, 812, 814 | 806 yes | 794 |
| I artefacts | 811, 830 | no | M8 713 |
| J conformance | 817, 818, 819 | 818 yes | 816 |
| K release | 820, 821, 822, 833, 834 | 834 yes | 795 |
| L integration | 813, 815, 816, 823, 824, 825, 826, 827, 828, 829, 835, 831, 832 | 825–828 yes | lanes C–H |

---

### Task 790: see M8 713 (deleted)
The target-cli scaffold is built by **M8 713**, with this milestone's interface (`ICliModule { cliWriter;
cliConformanceDriver }`, `createCliModule(modelNamingService, goToolchain?, repositoryDirectory?)`) and its test
`it('refuses a cli target without a go target')`, with `MissingDependencySDK` saying "add `targets.go`" (R-3).
`cliRefusalRegistry` starts empty there; 793 fills it.

### Task 791: see M8 711 (deleted)
The Go naming subpath `@stainlex/target-go/naming` and the generic placement rule are built by **M8 711**, with the
union export list, which includes `IGoModuleRequirement` and `IGoModuleSum`.

### Task 792: seed the CLI's Go modules (M)
- **Files.**
  - `tools/seeds/go-modules.txt`: add the design §4.5 set (D202: S's versions, S's hand-only modules excluded) and
    its transitive pins from S's `go.sum` (versions only, which are facts, not code).
  - `packages/targets/cli/src/constants/cli-module-requirements.constant.ts`: `cliModuleRequirements` and
    `cliModuleSums`, typed with `IGoModuleRequirement` and `IGoModuleSum` imported from `@stainlex/target-go/naming`
    (M8 711).
- **Tests.** `it('pins every module the runtime imports')`, which reads the runtime's import lines;
  `seed-offline-caches.spec.ts` stays green; the cache key changes.
- **Commit:** `build(seeds): seed the cli target's Go modules`. **Depends on:** —.

### Task 793: shape finder, registry, diagnostics (M)
- **Files.**
  - `src/services/cli-shape-finder.service.ts`
  - `src/constants/cli-refusal-registry.constant.ts`
  - `src/constants/cli-unsupported-rows.constant.ts`
  - `packages/diagnostics/src/constants/stainlex-diagnostics.constant.ts`: add `CLI/CommandNameCollision` (Error),
    `CLI/GoModuleUnresolved` (Error) and `CLI/DerivedName` (Note, D209, raised from M8 707's `isProductionRepoDerived` /
    `isBinaryNameDerived`), owner F30; the `CLI/` category is suggest-and-confirm (M8 731)
  - the diagnostic catalogue (`tools/generate-diagnostic-catalogue.mjs` output)
- **Interfaces.** `ICliShape { kind: CliShapeKind; configPath: string; detail: string }`;
  `CliShapeKind { unsupportedMethodType, unsupportedCookie, unsupportedContentType, commandNameCollision,
  goModuleUnresolved, derivedName }`.
- **Tests.**
  - `it('warns CLI/UnsupportedCookie and omits the method')`, and the same for the other two kinds.
  - `it('names both config paths in a collision')`.
  - `it('names targets.go.production_repo when the module is unresolved')`.
  - `it('puts owner and evidence in detail, not the message')`.
- **Commit:** `feat(target-cli): find unwritable shapes and register refusals`. **Depends on:** M8 713.

### Task 794: the command tree (M)
- **Files.** `src/services/cli-command-tree.service.ts`; `src/interfaces/i-cli-command-tree.ts`,
  `i-cli-command-group.ts`, `i-cli-command-leaf.ts`; `src/enums/cli-handler-kind.enum.ts` (`plain`, `paginated`,
  `binaryResponse`, `streaming`).
- **Interfaces.**
  - `ICliCommandGroup { name; fileStem; leaves }`. The `name` is kebab and colon-joined (design §3.1). The
    `fileStem` is the concatenated lower-case path.
  - `ICliCommandLeaf { name; goVariable; handlerKind; method; serviceChain; bodyKind }`.
- **Tests.**
  - `it('joins sub-resources with a colon')`
  - `it('keeps declaration order')`
  - `it('drops a method with cli.enabled false and an empty group')`
  - `it('puts $client methods at the root')`
  - `it('reports a collision instead of overwriting')`
  - `it('excludes methods excluded for go')`
- **Commit:** `feat(target-cli): build the command tree from the sdk model`. **Depends on:** M8 711, 713.

### Task 795: module identity (S)
- **Files.** `src/services/cli-module-identity.service.ts`; `src/interfaces/i-cli-module-identity.ts`.
- **Interfaces.** `ICliModuleIdentity { modulePath; binaryName; sdkModulePath; sdkVersion; goVersion }`. The rules
  are design §4.3. The repo and binary (D209) are read already resolved from `ICliTargetModel` (M8 707); this
  service no longer derives them.
- **Tests.**
  - `it('reads the resolved repo and binary from the model')` (the derivation rules are M8 707's tests)
  - `it('appends the major suffix')`
  - `it('takes go_sdk_package and go_sdk_version over the defaults')`
  - `it('falls back to the Go repo's released version from dependencyReleases')` (U-8)
  - `it('defaults the go directive to what the CLI's modules need, not to the Go target default')` (2026-12-25, R45:
    1.24.4, from `cli-docs` v3.1.0; a lower `go_language_version` is refused)
- **Commit:** `feat(target-cli): resolve the cli module identity`. **Depends on:** M8 707, 711, 733.

### Task 796: runtime `internal/requestflag` (L)
- **Files.** `packages/targets/cli/runtime/internal/requestflag/{requestflag.go,innerflag.go}` and their
  `_test.go` files.
- **Behaviour** (appendix A.9, A.21):
  - `Flag[T]` with `PathParam`, `QueryPath`, `HeaderPath`, `BodyPath`, `FileInput`, `Required`, `Sources`, `DataAliases` and
    `Local` (S's generator delta, `requestflag.go`);
  - `InnerFlag[T]` and `WithInnerFlags`;
  - relaxed YAML or JSON values; repeatable flags build arrays;
  - `ExtractRequestContents`, `ApplyStdinDataToFlags`, `GetMissingRequiredFlags` and `CheckInnerFlags`.
- **Tests.** Go tests for each value type, inner flags and alias rewriting, run by a process spec on the seeded
  cache.
- **Commit:** `feat(target-cli): add the request flag runtime`. **Depends on:** 792.

### Task 797: small runtime packages (M)
- **Files.** `runtime/internal/{apiquery,apiform,binaryparam,debugmiddleware}/*.go` and their tests.
- **Behaviour.**
  - Query encoding: brackets or dots nesting, comma or repeat arrays (A.24).
  - Multipart form encoding of maps holding readers.
  - Binary-parameter `-` (stdin) handling.
  - A request and response logger that redacts `Authorization` and credential headers.
- **Tests.** Go tests for each format and for the redaction.
- **Commit:** `feat(target-cli): add the query, form, binary and debug runtime`. **Depends on:** 792.

### Task 798: runtime `flagoptions.go` (L)
- **Files.** `runtime/pkg/cmd/flagoptions.go` and `flagoptions_test.go`.
- **Behaviour.** Appendix A.21 and A.22, with slots for the SDK `option` import:
  - `BodyContentType` and `FileEmbedStyle`;
  - `flagOptions(cmd, nested, array, bodyType, ignoreStdin)`;
  - the stdin merge, with flags winning;
  - embedded files: `@`, `@file://`, `@data://`, `\@` and the UTF-8 sniff;
  - multipart readers and data aliases.
- **Tests.** `it('lets a flag win over the same stdin key')`; `it('sends a binary file as base64 and text as a
  string')`; `it('escapes a leading \\@')`; `it('refuses to merge flags into a non-map body')`.
- **Commit:** `feat(target-cli): add flag-to-request-option runtime`. **Depends on:** 796, 797.

### Task 799: runtime `cmdutil` (L)
- **Files.** `runtime/pkg/cmd/{cmdutil.go,cmdutil_unix.go,cmdutil_windows.go,cmdutil_test.go}`.
- **Behaviour.** Appendix A.17–A.20:
  - `OutputFormats`, `ValidateBaseURL` and `getDefaultRequestOptions` (with an SDK import slot);
  - `ShowJSON` and `ShowJSONIterator` (the iterator has a raw-JSON accessor slot for D201);
  - the pager threshold and `$PAGER`;
  - `writeBinaryResponse`, colour and `isInputPiped`.
- **Tests.** `it('prints plain JSON when stdout is not a terminal')`; `it('falls back from explore with a warning
  only when explicit')`; `it('stops at max-items')`; `it('honours NO_COLOR before FORCE_COLOR')` (D205). The tests cross-compile for
  Windows (`GOOS=windows go test -c`, as C `scripts/test:16`).
- **Commit:** `feat(target-cli): add output, pager and request-default runtime`. **Depends on:** 792.

### Task 800: runtime `internal/jsonview` (L)
- **Files.** `runtime/internal/jsonview/{explorer.go,staticdisplay.go}` and their tests.
- **Note (2026-12-25, ruling R55, binding):** the explorer has its own screen loop on `charmbracelet/x/term`, without
  bubbletea. Its tests script raw keys. See the note under D202.
- **Behaviour.** A bubbletea fold-and-search explorer over a `gjson.Result` and over an `Iterator[T]`
  (`Next`/`Current`/`Err`):
  - arrows and vim keys navigate, `/` searches, `p` prints, `r` shows raw, `q` quits;
  - static pretty display for `pretty`.
- **Tests.** Scripted `tea.KeyMsg` sequences against the model, asserting `View()` text. No real terminal is used.
- **Commit:** `feat(target-cli): add the json explorer runtime`. **Depends on:** 792.

### Task 801: autocomplete and suggestions (M)
- **Files.** `runtime/internal/autocomplete/{autocomplete.go,autocomplete_test.go}`;
  `runtime/internal/autocomplete/shellscripts/{bash_autocomplete.bash,zsh_autocomplete.zsh,
  fish_autocomplete.fish,pwsh_autocomplete.ps1}`, each with a `{{binary}}` slot; `runtime/pkg/cmd/suggest.go`
  (jaro-distance command suggestions).
- **Tests.** `it('completes commands and flags through __complete')`; `it('suggests the nearest command')`.
- **Commit:** `feat(target-cli): add shell completion and command suggestions`. **Depends on:** 797.

### Task 802: `internal/mocktest` (S)
- **Files.** `runtime/internal/mocktest/mocktest.go`.
- **Behaviour.** Runs the CLI in-process with args and optional stdin against `TEST_API_BASE_URL`, else
  `http://localhost:4010` (A.35). Only the mock host may be dialled.
- **Tests.** A process spec against a local stub server.
- **Commit:** `feat(target-cli): add the mock-server test helper`. **Depends on:** 801.

### Task 803: runtime files service (S)
- **Files.** `src/services/cli-runtime-files.service.ts`; `src/constants/cli-runtime-provenance.constant.ts`;
  `src/services/cli-runtime-provenance.spec.ts`.
- **Behaviour.** Lists `runtime/**` in sorted order, fills the module-path, SDK-import, binary and surface slots,
  and refuses an unfilled slot by reusing the `UnfilledTemplateSlotException` pattern of target-go.
- **Tests.** `it('fills every slot')`; `it('names an appendix row for every runtime file')`.
- **Commit:** `feat(target-cli): write the fixed runtime files`. **Depends on:** 796.

### Task 804: `cmd.go` renderer (M)
- **Files.** `src/services/cli-root-command.service.ts`.
- **Behaviour.** Design §3.7 and §3.8, appendix A.4–A.8:
  - the global flags in pin order;
  - one client-option flag per option with `cli.EnvVars(read_env…)`;
  - `--environment` when there is more than one environment;
  - the groups;
  - `@manpages`, `__complete`, `@completion` and `generateManpages`.
- **Tests.** A golden for petstore-v3; `it('adds --environment only for several environments')`; `it('sources each
  credential flag from its read_env')`.
- **Commit:** `feat(target-cli): render the root command`. **Depends on:** 794, 795.

### Task 805: `main.go` and `version.go` (S)
- **Files.** `src/services/cli-entry-point.service.ts`.
- **Behaviour.**
  - Appendix A.1, A.2 and A.27: the base-URL env check reads the SDK's base-URL `read_env`.
  - The SDK error type comes from the Go naming subpath.
  - The version is the CLI repo's own (R-1), with the `x-release-please-version` marker that stainlex's F38 updater bumps.
- **Tests.** Goldens only. The process case for API errors runs in 827 (P-5).
- **Commit:** `feat(target-cli): render the entry point and version`. **Depends on:** 804.

### Task 806: resource file renderer (L)
- **Files.** `src/services/cli-resource-file.service.ts`; `src/services/cli-handler-renderer.service.ts`;
  `src/constants/cli-surface-slots.constant.ts`.
- **Behaviour.** Design §3.2:
  - command variables plus handlers for `plain`, `paginated` (raw single page, else `<M>AutoPaging` and
    `--max-items`), `binaryResponse` (`--output/-o`) and multipart;
  - empty typed params;
  - the positional path fallback;
  - the v1 page-item raw-JSON adapter.
- **Tests.**
  - `it('compiles against the v1 and the v2 Go SDK of one spec')` (process spec).
  - `it('calls AutoPaging unless the format is raw')`.
  - `it('adds --output to binary responses')`.
  - `it('fills the first path parameter from a positional argument')`.
- **Commit:** `feat(target-cli): render resource commands and handlers`. **Depends on:** 794, 807.

### Task 807: flag mapper (M)
- **Files.** `src/services/cli-flag-mapper.service.ts`; `src/interfaces/i-cli-flag.ts`.
- **Behaviour.** Design §3.3:
  - Go flag type per schema; one location per flag; `Required`.
  - Inner flags one level deep; `FileInput` for `format: binary`.
  - (2026-12-25, M8 733 review) Owns the skip cascade for properties and parameters the Go SDK skips (M8 733 cascades resources, methods and models only): `it('omits the flag of a property the Go SDK skips')`. <!-- R35-807 -->
  - Data aliases (S3); kebab names through the SDK model casing.
  - Order from `schema-property-order.constant.ts`.
- **Tests.** `it('routes path, query, header and body flags to their locations')`; `it('orders flags as the shared
  property order')`; `it('marks a binary string FileInput')`; `it('adds inner flags for one object level')`.
- **Commit:** `feat(target-cli): map parameters to request flags`. **Depends on:** 794, M8 707.

### Task 808: format defaults (S)
- **Files.** `cli-root-command.service.ts` and `cli-handler-renderer.service.ts`.
- **Behaviour.** Design §3.5 (U-2):
  - `default_format` and `default_error_format` become the flag `Value`;
  - `default_json_get_format` and `cli.format` become a command default used when `--format` is not explicit;
  - `cli.filter` becomes the default transform;
  - `jsonl` is accepted at both levels.
- **Tests.** `it('uses the method format when --format is not given')`; `it('lets --format override cli.format')`.
- **Commit:** `feat(target-cli): honour cli format and filter defaults`. **Depends on:** 806, M8 705, 707.

### Task 809: generated tests (M)
- **Files.** `src/services/cli-test-file.service.ts`.
- **Behaviour.** Appendix A.35. One `Test<Group><Leaf>` per leaf, with subtests:
  - `regular flags`;
  - `inner flags`, which calls `requestflag.CheckInnerFlags`;
  - `piping data`.
  Values come from the writer-kit test-value deriver, with the credential flag first. No `t.Skip` (U-4).
- **Tests.** Goldens; `go test` against the F35 mock server in 825.
- **Commit:** `feat(target-cli): render the generated command tests`. **Depends on:** 806.

### Task 810: package files (M)
- **Files.** `src/services/cli-package-files.service.ts`; `src/constants/cli-scripts.constant.ts`.
- **Behaviour.** Design §2 and §4.4, appendix A.33 and A.34:
  - `go.mod`, which requires the SDK at its version, with no `replace`;
  - `go.sum` from 792's constants;
  - `scripts/` `bootstrap`, `build`, `format`, `link`, `lint`, `run`, `test`, `unlink` and `mock`. The mock reuses
    the Go target's F35 mock script and runs `go test`, then the Windows `go test -c`.
  - `.stats.yml`.
- **Tests.** Goldens; `it('writes no replace directive')`; `it('runs go mod tidy in bootstrap')`.
- **Commit:** `feat(target-cli): write the cli package files and scripts`. **Depends on:** 792, 795.

### Task 811: language profile and artefacts (M)
- **Files.** `src/services/cli.language-profile.ts`; `src/constants/cli-readme-text.constant.ts`.
- **Behaviour.** README sections in L's order (A.36):
  - Installation: `go install …/cmd/<bin>@latest`, plus Homebrew when `publish.homebrew` is set;
  - Running locally;
  - Usage, with one example from the first enabled method;
  - Environment variables, from `read_env`;
  - Global flags;
  - Passing files;
  - Explicit encoding;
  - Linking different Go SDK versions.
  Plus `LICENSE`, `CONTRIBUTING.md` and `SECURITY.md` through `packages/artefacts`. There is no `api.md`.
- **Tests.** README golden; `it('lists every read_env variable')`; the attribution follows
  `readme.include_stainless_attribution`.
- **Commit:** `feat(target-cli): write the cli readme and repository files`. **Depends on:** M8 713.
