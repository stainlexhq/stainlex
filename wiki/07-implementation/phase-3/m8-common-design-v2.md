---
title: M8 common modules design (v2) — the seams every phase 3 feature builds on
version: 2
status: draft 2026-12-24, decisions ruled overnight by delegation (D167–D179); challenge round applied 2026-12-25; awaiting the maintainer's review
milestone: M8
supersedes: m8-design-v1.md (never built; kept unchanged)
---

# M8 common modules design (v2)

Stainlex is the open-source SDK generator with the full functionality of Stainless and native `stainless.yml`
migration. M8 v2 is the first of the two common milestones of phase 3 ([phase 3 plan v2](../phase-3-plan-v2.md)); the
other is M19, `stainlex.yml` and the importers ([M19 design](m19-stainlex-config-design-v1.md)). When both land, four
feature milestones run in parallel: the generated MCP server (M9, [design](m9-mcp-design-v2.md)), the generated Go
CLI (M10, [design](m10-cli-design-v2.md)), `stainlex mcp` (M11, [design](m11-stainlex-mcp-design-v2.md)) and the
docs site (M20, [design](m20-docs-design-v1.md)).

M8 v2 builds no feature. It lands the seams those four consume, each named by package, file and interface, and two
walking skeletons that prove the seams join. The exact signatures (their single canonical copy) are on
[appendix 1](m8-common-design-appendix-v2.md); the evidence table, the U-rows, the SDKJSON field map and the
renumber's file list are on [appendix 2](m8-common-design-appendix-2-v2.md). The tasks are on the
[M8 common plan](m8-common-plan-v2.md) and [tasks 2](m8-common-plan-tasks-2-v2.md).

This design rests on `develop` at `fa15b4b1` (after M18 merged, PR #55), read file by file on 2026-12-24, on the
stage 1 research pages (`wiki/03-competitor-reference/`) and on the 14 evidence pins fetched that day. The
challenge round of 2026-12-25 (34 seam rows reconciled against M9, M10, M11, M19 and M20) is applied throughout;
its outcome table is on the [decision log](../../06-decisions/decision-log-phase-3-m8-v1.md).

---

## 0. Decisions (ruled overnight; the maintainer may overturn any)

Each ruling follows the delegated pattern: scalable and long-term, Stainless parity first, convert once, one generic
seam, reuse, the standard tool, least brain work (P11).

| # | Decision | Ruling | Why | Cost if wrong |
|---|---|---|---|---|
| D167 | What M8 v2 covers | Seams, snippets, SDKJSON and the renumber; observed pages move to the feature milestones | Stage 1 pinned 14 references; each feature design cites them | Low |
| D168 | Phase renumber and count | Phase 3 = F30, F31, F36, F45, F47, F48, F49; 4 = F43, F44; 5 = F24–F28, F32; 6 = F29, F33; 49 features | F36 and F45 joined phase 3 (M20); D129 was never applied | Low |
| D169 | Where the MCP server writer lives | **Replaced by M9 D190:** a module of `@stainlex/target-typescript` (`typescript-mcp.module.ts`); no hosted-target seam | One consumer; the atomic output swap, check order and skip patch all already work inside the TypeScript writer; Stainless has no MCP target | Low: extracting later is one package move |
| D170 | How a dependent target reads its host's names | One generic placement rule: any target may import `@stainlex/target-<x>/naming`; only Go exports one today (TypeScript needs none under D190) | One rule, one regex; serves M10 | Low |
| D171 | MCP exposure in the SDK model | `method.mcp: IMcpExposureModel` (`isExposed`, `tags`, `toolName`, `description`) extends `resource.mcp: IMcpResourceExposureModel` (`isExposed`, `tags`) | M9's endpoint tools and filter read them (D198, D199); a resource has no tool name, so it gets the narrower type | Low |
| D172 | One SDK description for docs, MCP and snippets | Stainless-compatible SDKJSON: flat types and the docs-search projection in `writer-kit`; builder `packages/sdk-json` run by core; delivered as `ITargetWriterContext.sdkJson` to a writer whose `isSdkJsonNeeded(model)` is true; `ISdkJson.docs.languages` written; no `buildSdkJson` on core | docs-platform reads SDKJSON and routes by `docs.languages` (`routing.ts:197,221`); the MCP search entries share `stainlessPath`; the trigger depends on the model (TypeScript only with `mcp_server`) | Medium |
| D173 | The code-snippet renderer | One `CodeSnippetService` in `writer-kit` over `ILanguageProfile.renderSnippet`; curl from `HttpSnippetService`; README's call builder moves into it, byte-identical. It reads the existing `ICodeSnippetModel` (`x-stainless-snippets`), it does not replace it | Every consumer reads one renderer | Medium (README byte gate) |
| D174 | `x-stainless-snippets`, `x-stainless-examples` | A hand-written snippet replaces the generated `default`; each example adds `custom:<title>` | F36 acceptance 4; closes the P1 gap | Low |
| D175 | Library pins | Generated MCP server: `@modelcontextprotocol/sdk` `^1.32.3` (seeded exact), fuse.js 7.1.0, minisearch 7.2.0; stainlex's own MCP code: v2 `@modelcontextprotocol/server` and `client` 2.6.0 (stack v8, M11); S22 (`@valtown/deno-http-worker`) dropped; the generated server's versions live in one target-typescript constant | Parity for output (Stainless's later generations stayed on v1); fewer `npx` dependencies and the 2026-07-28 spec for stainlex's own code; M9 D192 replaced the socket worker | Low |
| D176 | Deno | Reuse S17 (`denoPins` 2.9.8), `pnpm seed:deno` and `ToolchainKind.deno`; the monitor's module is never imported into output, and the generated stdio runner is a fresh runtime template on the same mechanism (M9 D192(c)) | One Deno source; no 2.7/2.9 skew | Low |
| D177 | Conformance for MCP and CLI | `IConformanceDriver.buildTarget`, `dependencyTargets`; drivers `mcp` (in target-typescript) and `cli`; the CLI command map and the MCP manifest are written by each driver's `files(model)`, never into customer output | One harness; no stainlex-only file in a parity tree | Low |
| D178 | Several packages in one repo | The MCP package is `targetPackages` entry `{ target: 'typescript', directory: 'packages/mcp-server' }` sharing the SDK's version; `releaseAssetPattern` on `ITargetPackageModel` triggers `contents: write`; `Config/KeyNotApplicable` for release keys is M9 740's | SAPI's shape (`release-please-config.json:63-75`, `publish-npm.yml:46-48@f376717`) | Low |
| D179 | The hosted-name guard | One `hostedIdentifiers` list for every `--sdk-output` scan: the four existing ones plus `api.stainless.com`, `stlmcp.com`, `vscode.stainless.com`, `stldocs.app`, `@stainless/sdk-json`, `@stainless-api/docs`; bare `stainless.com` and the `@stainless-api/` scope stay allowed | The guard is one substring scan (`check-no-hosted-stainless.mjs:43-47,74-76`); a real config uses `@stainless-api/` as its own scope | Low |

---

## 1. Intent and constraints

**Intent.** After M8 v2, a feature milestone never edits `sdk-model`, `writer-kit`, `core`'s build loop, the
release publisher, the conformance harness or the snippet renderer to get started. It adds a module or a writer, a
driver and its own files.

**Constraints.**
- Targets read only the SDK model and `writer-kit` (R56, `tools/check-file-placement.mjs:137`); the one widening
  is the Go naming subpath (D170).
- Output is deterministic and offline (P3, P8): SDKJSON keeps model order, LF only; seeds are pinned.
- No change to TypeScript, Python or Go output when `mcp_server`, `targets.cli` and `targets.docs` are absent: every
  existing golden, parity and determinism compare passes unchanged (the M8 gate).
- `stainlex.yml` (M19) and `stainless.yml` read the same schema; M8 types keys the schema already validates. M19 owns
  the file, the superset keys and the importers.

---

## 2. The seams

| # | Seam | Package and files | Consumer | Task |
|---|---|---|---|---|
| S-0 | Writer contract split: `ITargetWriter` (`target`, `releaseState`, `checkCommands`, `ownedPaths`, `isSdkJsonNeeded`, `inspect`, `write`) and `ISdkTargetWriter` (adds `languageProfile`, `reservedTypeNames`, `readmeCheckCommand`, `buildCheckConfigFiles`, `snippetCheckCommand`, `buildSnippetCheckFiles`); `isSdkTargetWriter` | `writer-kit/src/ports/target-writer.port.ts`, `ports/sdk-target-writer.port.ts` | M20 (docs target), M9, M10 | 734 |
| S-1 | Typed config for `mcp_server`, `targets.cli`, method and resource `mcp`/`cli` | `packages/config/src/interfaces/i-mcp-*.ts`, `i-cli-*.ts` | model builder only (R56) | 704, 705 |
| S-2 | `ISdkModel.typescriptTarget` with `mcpServer: IMcpServerModel \| null` (`targets.node` resolved) | `sdk-model/src/interfaces/i-typescript-target-model.ts`, `i-mcp-server-model.ts` | M9 | 706 |
| S-3 | `ISdkModel.cliTarget` (resolved repository, slug and binary with derived flags), `IMethodModel.cli`, `IPropertyModel.cliDataAliases` | `i-cli-target-model.ts`, `i-method-cli-model.ts`, `i-property-model.ts` | M10 | 707 |
| S-4 | `method.mcp: IMcpExposureModel`, `resource.mcp: IMcpResourceExposureModel` | `i-mcp-exposure-model.ts`, `i-mcp-resource-exposure-model.ts` | M9, SDKJSON | 708 |
| S-5 | `ITargetPackageModel.directory`, `.releaseAssetPattern`; the MCP package entry | `i-target-package-model.ts` | release, M9 | 709 |
| S-7 | `@stainlex/target-go/naming` and the generic placement rule | `packages/targets/go/src/naming.ts`, `package.json` `exports` | M10 | 711 |
| S-8 | `@stainlex/target-cli` scaffold (preview writer, `ICliModule`, empty `cliRefusalRegistry`) | `packages/targets/cli` | M10 | 713 |
| S-9 | `MethodCallRenderService`, `CodeSnippetService`, `HttpSnippetService`; `ILanguageProfile.renderSnippet` | `writer-kit/src/services/` | README, M9, M10, M20 | 714–717 |
| S-10 | SDKJSON types incl. `ISdkJsonDocs`, `DocsSearchService`, `ISdkJsonDeclarationWriter` port | `writer-kit/src/interfaces/i-sdk-json*.ts`, `services/docs-search.service.ts` | M9, M20 | 718, 719 |
| S-10b | The builder `SdkJsonService` | `packages/sdk-json` (core only) | core | 718 |
| S-11 | Delivery: `isSdkJsonNeeded(model)`, `ITargetWriterContext.sdkJson` | `writer-kit`; `core/src/services/sdk-json-build.service.ts` | M9, M20 | 734, 720 |
| S-11b | Dependency targets: skip cascade, `ICheckConfigContext.resolveDependencyOutputPath`, `ITargetWriterContext.dependencyReleases` (`IDependencyRelease { version; goSumLines }`) | `writer-kit` interfaces; `core/src/services/dependency-target.service.ts` | M10 | 733 |
| S-12 | `buildTarget`, `dependencyTargets`; driver data types (`ICliCommandMap`, `IMcpDriverManifest`, `IMcpScenarioStep`) written by drivers' `files(model)`; shared client `createMcpStdioSession` | `writer-kit/src/ports/conformance-driver.port.ts`, `interfaces/`; `test/support/mcp-stdio-session.mts` | M9, M10, M11 | 722, 723, 727 |
| S-13 | Multi-package npm publish; `contents: write` from `releaseAssetPattern` | `packages/release/src/services/npm.registry-publisher.ts` | M9 | 725 |
| S-14 | One hosted-identifier list | `tools/check-no-hosted-stainless.mjs` | M9, M10, M20 | 726 |
| S-15 | Seeds: `mcpServerDependencies` constant (seeded by building a fixture), Go CLI modules | `packages/targets/typescript/src/constants/mcp-server-dependencies.constant.ts`, `tools/seeds/go-modules.txt` | M9, M10 | 702, 703 |

S-6 (hosted targets) is deleted with D169's replacement.

### 2.1 The MCP server inside the TypeScript target (D169 → M9 D190)

The MCP writer is a module of `@stainlex/target-typescript`: `typescript-mcp.module.ts`, `mcp-*.service.ts` and a
`runtime/mcp-server/` template folder, all M9's. The TypeScript writer appends `packages/mcp-server/**` when
`typescriptTarget.mcpServer` is non-null, so the output swap (`OutputFileWriterService.prepare/commit`), the check
order (SDK first, `link:../../dist/`) and the skip patch (`mcp: false` on the method, M9 part 2 §6) need no new
core seam. M8 task 727 lands the module skeleton (absorbing M9 741); MCP refusal rows are M9 760's rows in the
TypeScript registry.

### 2.2 Snippets (S-9, D173, D174)

| Consumer | Call | Milestone |
|---|---|---|
| README and api.md examples | `MethodCallRenderService.build` (moved from `artefacts/src/services/readme-example-call.service.ts`) | M8 (byte-identical) |
| SDKJSON `snippets['<language>.default']`, `['http.curl']` | `CodeSnippetService.renderMethodSnippets`, `HttpSnippetService.renderCurl` | M8 |
| MCP docs-search `perLanguage[...].example` | via SDKJSON | M9 |
| MCP `execute` tool text, CLI `--help` examples | the target's own `CodeSnippetService` | M9, M10 |
| Docs site samples, `openapi.code_samples`, `http.powershell` | via SDKJSON; PowerShell by M20 1571 | M20 |

- **A snippet is a whole program**, as Stainless's index holds it: import, client construction in README form, the
  call, and a use of the result (mux-ts `local-docs-search.ts:86-140`). The language parts are one profile member,
  `renderSnippet(parts)`, implemented by the TypeScript, Python, Go and CLI profiles.
- **Values** come from the method's README example, else `TestValueDeriverService` with required fields only,
  rendered by `TestValueLiteralService`. Each target module builds its own `CodeSnippetService` with its own
  `ITestValueTypeReader`.
- **curl** is target-neutral: base URL from the default environment, credentials as `$ENV_VAR`, values from a
  wire-name `ITestValueTypeReader` in `writer-kit`.
- **Precedence**: an `x-stainless-snippets` entry (sdk-model `ICodeSnippetModel`) replaces the generated `default`
  verbatim; each `x-stainless-examples` entry adds `custom:<title>` and a `custom:<title>` HTTP response (U-5);
  `document: false` gets none.
- **Type-checked** like README examples: `snippetCheckCommand` and `buildSnippetCheckFiles` on `ISdkTargetWriter`
  (S-0), run in each target's check (F36 acceptance 5).

### 2.3 SDKJSON and docs search (S-10, S-11, D172)

- **Types in `writer-kit`, builder in core.** Flat `i-sdk-json*.ts` files, so a target may read them (R56). The
  builder needs every configured target's snippet service, and only core holds them. Core builds once per build when
  any selected writer's `isSdkJsonNeeded(model)` is true (the TypeScript writer with `mcp_server`, M20's docs target),
  and passes it in `ITargetWriterContext.sdkJson`, else `null`. Written fresh from public consumers: the
  `@stainless/sdk-json` package declares no licence ([docs-stainless](../../03-competitor-reference/docs-stainless.md)).
- **`docs.languages`** lists the configured snippet languages plus `http`; docs-ui routes by it
  (`routing.ts:197,221`), so a forked Stainless docs site renders every language.
- **Addressing**: `stainlessPath` is `(resource) a.b > (method) m` or `... > (model) x` (docs-platform
  `routing.ts:61-62`), the key of every `snippets`, `snippetResponses` and `decls` map (`contexts/docs.tsx:43-47`).
- **Declarations** (`decls[language][stainlessPath]`) come from the optional profile port `ISdkJsonDeclarationWriter`;
  M8 ships it empty, M20 1570 implements TypeScript, Python and Go.
- **Docs search** is a `writer-kit` projection: `DocsSearchService.toMethodEntries` and `toReadmeEntries` (mux-ts
  `local-docs-search.ts:13-25`); the MCP module renders them from `context.sdkJson`. `mcp: false` methods stay in
  SDKJSON but leave the search entries and the methods registry (U-3).

### 2.4 Conformance drivers (S-12, D177)

- **`mcp`** (in target-typescript, M9 762): `buildTarget: 'typescript'`, variant `{ name: 'mcp', targetOptions: {
  mcp_server: true } }`; it writes its `IMcpDriverManifest` from `files(model)` and turns each scenario call into one
  `execute` call, `async function run(client) { ... }` (SAPI `src/code-tool.ts:31,68`).
- **Shared client.** `test/support/mcp-stdio-session.mts` on `@modelcontextprotocol/client` 2.6.0, written by 727,
  used by M9 and M11; that the v2 client negotiates down to the v1 server is U-10, proved by 727.
- **`cli`**: `dependencyTargets: ['go']`; the driver writes `cli-command-map.json` into its own directory from
  `files(model)` (`conformance-driver.port.ts:90`) and runs the built CLI per call.

### 2.5 Release (S-13, D178)

The MCP package is `targetPackages` entry `{ target: 'typescript', packageName, directory: 'packages/mcp-server',
registries: [npm], releaseAssetPattern }`. It shares the SDK's version: the existing JSON extra-file updater bumps
`packages/mcp-server/package.json` and `manifest.json` `$.version`, as SAPI lists them. `NpmRegistryPublisher`
publishes every npm package (today `findNpmPublishing` takes the first), at `contents: write` only when a package has a
`releaseAssetPattern` (the `.mcpb`, set by M9 757; SAPI `publish-npm.yml:19-20,51-53`). Differing
`mcp_server.publish.release.*` values are M9 740's `Config/KeyNotApplicable`.

---

## 3. Competitor comparison: what M8 makes simpler or better

| Topic | Stainless | Fern / Speakeasy | Stainlex after M8 |
|---|---|---|---|
| One SDK description | SDKJSON from a hosted, unlicensed generator | Internal IRs | SDKJSON built locally, offline, open source, from the SDK model |
| Snippets | Hosted codegen; hand-written via `x-stainless-snippets` | Per generator; `x-codeSamples` | One renderer for README, docs, MCP and CLI; hand-written wins; type-checked |
| MCP docs search | Hosted API default until 2026-03-27 | Fern none in the server | Local by construction |
| Hosted coupling | `api.stainless.com`, `stlmcp.com`, `vscode.stainless.com` defaults, now dead | Hosted dashboards | Guarded out of every generated file (D179) |

Sources: [mcp-stainless](../../03-competitor-reference/mcp-stainless.md), [mcp-comparison](../../03-competitor-reference/mcp-comparison.md),
[docs-stainless](../../03-competitor-reference/docs-stainless.md), [docs-comparison](../../03-competitor-reference/docs-comparison.md),
[cli-comparison](../../03-competitor-reference/cli-comparison.md).

## 4. Migration

M8 adds no import path of its own; every team arrives through M19's importers into `stainlex.yml`.
- **Stainless:** the keys M8 types already validate; the per-tool `mcp` keys feed M9's endpoint tools (D171);
  `x-stainless-snippets` and `x-stainless-examples` now take effect. A forked Stainless docs site swaps
  `generateSDKJSON` for stainlex's output (M20).
- **Fern / Speakeasy:** M19 D186 converts annotations to config once and never edits the spec: `x-fern-examples`
  maps to `readme.example_requests` (from-fern `:87`). Whether an imported spec's `x-codeSamples` feeds SDKJSON or
  raises `Import/PartialMapping` is open for the maintainer.
- **Mintlify / ReadMe:** M20's docs import reads SDKJSON like every other docs path.

## 5. Least-brain-work check (P11)

- **Zero-config default:** snippets, SDKJSON and docs search need no key; the MCP server and the CLI turn on with one
  Stainless key each.
- **One command per job:** `stainlex build` writes everything; no snippet or SDKJSON command is added.
- **Errors say what to do next:** a missing Deno names `pnpm seed:deno` or the install URL; a missing Go seed names
  `pnpm seed:go-modules`; a derived CLI name raises M10's Note naming the key.
- **New keys or flags: none.**

## 6. M18 obligations, applied to the new targets

| Obligation | How M8 meets it | Task |
|---|---|---|
| Refusal registry and matrix row | `cliRefusalRegistry` (empty; M10 793 fills); MCP rows join the TypeScript registry (M9 760) | 713 |
| Diagnostics with `detail` | Dependency cascade skips and snippet derivation omissions put owner and reason in `detail` | 715, 733 |
| `--skip-unsupported` | A CLI refusal skips through `UnsupportedSkipService`; a Go skip cascades to the CLI | 733 |
| Shared field order | Snippet arguments, SDKJSON params and curl bodies follow `schema-property-order.constant.ts` | 715, 716, 718 |
| R56 | Targets import `sdk-model`, `writer-kit` and the Go naming subpath; `sdk-json` never | 711 |
| Deterministic, offline | SDKJSON and snippet goldens compared across two runs; seeds pinned | 702, 703, 718 |
| Hosted-name guard | One list; every fixture SDK clean | 726 |

## 7. Evidence

Every Stainless shape above cites a pin as file:line: appendix 2 §A (E-1 to E-22, U-1 to U-10). MUXH and CG are
post-Stainless customer pipelines; SAPI and RUN are Stainless vintage. Castiron output (openai-go `e75e3aaf`) is not
used.

## 8. Acceptance and proof

| Gate line | Proof | Task |
|---|---|---|
| Renumber and 49 features | `check-phase-gate.py` (and `--self-test`), `generate-key-ownership.mjs --check`, `verify-wiki` F1–F49 | 700 |
| Writer split additive | Every existing writer typechecks as `ISdkTargetWriter`; the support-matrix tool accepts a writer with no profile | 734 |
| Model and config seams additive | `pnpm typecheck`; every existing golden byte-identical | 704–709 |
| README bytes unchanged after the move | TypeScript, Python and Go README goldens byte-identical | 714 |
| Snippets correct and checked | Per-language goldens; `tsc`, pyright and `go vet` on the basic fixture's snippets offline | 715–717 |
| `x-stainless-snippets` verbatim; examples as `custom:` | Acceptance specs on SDKJSON | 721 |
| SDKJSON deterministic and docs-ui-addressable | Same bytes on two runs; keys match `StainlessPathPattern`; `docs.languages` set | 718 |
| SDKJSON only when needed | Not built without `mcp_server` or a docs target | 720 |
| Docs-search entries match the observed record | Field-for-field against appendix 1 §D | 719 |
| Drivers keyed and staged | `mcp` builds `typescript`; `cli` stages `go`; driver files never in customer output | 722, 723 |
| Two-package publish | `.` and `packages/mcp-server`; `contents: write` only with `releaseAssetPattern` | 725 |
| Guard bans the hosts | Guard spec; every fixture SDK clean | 726 |
| Skeletons green offline | MCP: TypeScript output byte-identical without `mcp_server`; with it, `tsc` passes and the shared client lists `execute` and `search_docs`; CLI: `go build`, `go vet` and one `await` scenario | 727, 728 |
| `pnpm check` green on Windows; growth under 10 % | Full gate; timing | 730, 732 |

**Done and verified** means every row has its named test, each fails without its change (reviewer checks), and the
proof page (task 732) lists the commands and their output.
