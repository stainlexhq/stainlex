---
title: M8 common modules plan (v2) — constraints, task index and tasks 700–715 (710 and 712 deleted)
version: 2
status: draft 2026-12-24, written for the overnight rulings D167–D179; challenge round applied 2026-12-25; awaiting the maintainer's review
milestone: M8
---

# M8 common modules plan (v2)

> **For agentic workers:** use superpowers:subagent-driven-development. Each task's brief is its section below or on
> [tasks 2](m8-common-plan-tasks-2-v2.md) (716–734, the lanes and the cross-milestone table). Read the
> [M8 common design](m8-common-design-v2.md) once for context; signatures are on [appendix 1](m8-common-design-appendix-v2.md),
> evidence and the renumber list on [appendix 2](m8-common-design-appendix-2-v2.md). A brief cites a section, never
> restates it.

**Goal.** Land the seams M9, M10, M11 and M20 consume, so that each feature milestone starts by adding a writer, a
driver and its own files, never by editing a shared package. Stainlex is the open-source SDK generator with the full
functionality of Stainless and native `stainless.yml` migration.

**Spec.** [F20](../../02-spec/f20-target-contract.md), [F30](../../02-spec/f30-cli-target.md),
[F31](../../02-spec/f31-mcp-server.md), [F36](../../02-spec/f36-code-samples.md), [F45](../../02-spec/f45-docs-site.md),
[F8](../../02-spec/f08-openapi-extensions.md), [F38](../../02-spec/f38-versioning-and-release.md),
[F39](../../02-spec/f39-publishing.md), [F35](../../02-spec/f35-tests-and-mock-server.md); decisions D167–D179 on the
[decision log — phase 3, M8](../../06-decisions/decision-log-phase-3-m8-v1.md). Every task is written for the ruled
option; a ruling the maintainer overturns changes the briefs that list it under "Waits on".

**Branches.** An integration branch `p3-common` from `develop`, shared with M19 (the controller names it); M8 lanes
stack on it in `C:/AtoaWorkspace/stainlex/worktrees/<lane>` (check a lane is free first). Draft PRs only.

## Global constraints

- **Phase 2's engineering standards hold** ([code conventions](../conventions/code-conventions-v1.md),
  [naming conventions](../conventions/naming-conventions-v1.md)): files ≤ 300 lines, functions ≤ 60, complexity ≤ 8,
  ports not globals, `I`-prefixed interfaces, typed exceptions, no `eslint-disable`, detailed JSDoc.
- **Additive.** With `mcp_server`, `targets.cli` and docs absent, every existing golden, parity, conformance and
  determinism compare passes byte-identical. A task that changes an existing golden names the change; only 700 may.
- **R56.** Targets import `@stainlex/sdk-model`, `@stainlex/writer-kit` and `@stainlex/target-go/naming` only.
  `@stainlex/sdk-json` is imported by core, never a target.
- **Evidence.** A Stainless shape cites appendix 2 §A or a U-row; never invented. Runtime files written fresh.
- **P3, P8.** No network in a spec. Seeds are pinned (stack v7, v8). SDKJSON and snippets compared across two runs.
- **Shared files with M19.** `packages/config/src/interfaces/` (704, 705), the method `cli.format` choice (705) and
  the extension constants 707 and 721 edit (`extension-catalogue.constant.ts`, `honoured-extensions.constant.ts`) are
  also touched by M19 (1500-series). M8 merges these first; M19 rebases. Neither renames the other's lines.
- **Duplicates removed (challenge round).** M10 790, 791 → see M8 713, 711; M9 741 → see M8 727; M20 1545 → see
  M8 720; M20 1544 → adopts M8 734. M8 725 no longer raises `Config/KeyNotApplicable` (see M9 740); M20 1558 keeps
  only its runtime-tree scan (see M8 726 for the list).
- **Verification.** Affected specs per task; the full gate (`pnpm check`) on the integration tip only, run alone,
  vitest `--maxWorkers=2`.

## Review focus

Each failure mode has a named test; a reviewer checks it exists and fails without the change.
1. **An existing SDK changes.** The determinism manifest compare on every lane tip (all tasks).
2. **README bytes drift after the move.** `it('writes the same README bytes for every fixture')` (714).
3. **A hand-written snippet is overwritten.** `it('keeps x-stainless-snippets text verbatim')` (721).
4. **SDKJSON is built for every TypeScript build.** `it('builds SDKJSON only when a selected writer needs it')` (720).
5. **A target imports a target root or sdk-json.** Placement-check self-test cases (711).
6. **A per-tool `mcp` key is dropped.** `it('carries mcp.tool_name and the resource tags to the method')` (708).
7. **SDKJSON is not addressable by the docs UI.** `it('keys every snippet by a stainlessPath the docs UI parses')` (718).
8. **A second npm package is not published.** `it('publishes . and packages/mcp-server')` (725).
9. **A Stainless service host reaches output.** The guard spec over every fixture SDK (726).

---

## Task index

| Tasks | Lane | Sizes | What |
|---|---|---|---|
| 700, 701, 731 | A, wiki | L, S, S | Renumber and 49 features; carry-over notes; names page |
| 702, 703, 729, 730 | G, seeds and CI | M, S, S, S | MCP server dependency constant and seeds; Go seeds; CI prepared; timing |
| 704–709 | B, config and model | M, M, L, M, M, M | Typed config; `typescriptTarget`, `cliTarget`, `mcp` exposure, package directory and release asset |
| 734, 711, 713, 733 | C, targets | M, M, M, M | Writer contract split; Go naming subpath; `target-cli` scaffold; dependency targets in core |
| 714–717 | D, snippets | L, L, M, M | Call builder moved; `CodeSnippetService`; curl; snippet type-check |
| 718–721 | E, SDKJSON | L, M, M, S | `sdk-json`; docs-search projection; core wiring; P1 gap closed |
| 722–726 | F, drivers and release | M, M, S, M, S | Driver seam and protocol types; Deno reuse; multi-package publish; guard |
| 727, 728, 732 | H, skeletons and close | L, M, M | MCP module skeleton in target-typescript (absorbs M9 741); CLI skeleton; proof and close |

33 tasks: 6 L, 19 M, 8 S. 710 and 712 are deleted (D169 replaced by M9 D190); 735–739 are spare for splits.

---

## Lane A — wiki

### Task 700: phase renumber and 49 features (L)
- **Do.** Appendix 2 §C, one commit per concern, behind `check-phase-gate.py` and the key-ownership check.
- **Files.** As appendix 2 §C. **Tests.** `python tools/check-phase-gate.py` and `--self-test`;
  `node tools/generate-key-ownership.mjs --check`; `cli-program.service.spec.ts` (phase 4 for F43); the Go and Python
  owner-text specs; `python tools/verify-wiki.py` gap check F1–F49 (run once, `timeout 900`).
- **Commit:** `docs(wiki): phase 3 is F30, F31, F36, F45, F47–F49; 49 features (D168)` and
  `chore(config): regenerate key ownership for the phase renumber (D168)`. **Depends on:** —. **Waits on:** D168.

### Task 701: carry-over notes and the agent brain (S)
- **Do.** One dated note per item of D129's carry-over table on its F-page; `build-order.md` gets the D168 order as a
  dated note; `project-phase-status.md` updated and `brain-index.mjs` rerun.
- **Commit:** `docs(wiki): carry phase 2 re-owned items to phase 4 (D129, D168)`. **Depends on:** 700.

---

## Lane G — seeds (CI and timing are on tasks 2)

### Task 702: the MCP server dependency constant and its seed (M)
- **Files.** `packages/targets/typescript/src/constants/mcp-server-dependencies.constant.ts` (create:
  `mcpServerDependencies`, server group: `@modelcontextprotocol/sdk` `^1.32.3`, `fuse.js` 7.1.0, `minisearch` 7.2.0,
  and the rest of SAPI's runtime list at the versions RUN's `yarn.lock` resolves; `deno` reads `denoPins`; no
  `@valtown/deno-http-worker`, S22 dropped); `tools/seed-sdk-store.mjs` adds it to `seedCacheKeyInputs` and seeds by
  building the readme fixture with `mcp_server: true` (the existing pattern, no text list); root `package.json`
  devDependency `@modelcontextprotocol/client` 2.6.0 for the shared test client (stack v8); `seed-sdk-store.spec.ts`.
  M9 753 reads the constant; M9 759 adds the Worker group to the same file.
- **Tests.** `it('changes the seed cache key when mcpServerDependencies changes')`; an offline install of the built
  fixture's `packages/mcp-server` (runs once 727 writes the module; until then, of the constant's list).
- **Commit:** `build(seeds): one constant for the MCP server's dependencies, seeded offline (stack v7, v8)`.
  **Depends on:** —. **Waits on:** D175.

### Task 703: Go CLI module seeds (S)
- **Files.** `tools/seeds/go-modules.txt` gains E-20's modules at STLCLI's versions and their `go.sum` closure;
  `seed-offline-caches.spec.ts`.
- **Tests.** `it('resolves urfave/cli/v3 from the seeded module cache with GOFLAGS=-mod=mod GOPROXY=off')`.
- **Commit:** `build(seeds): seed the Go CLI modules offline (stack v7)`. **Depends on:** —. **Waits on:** D175.

---

## Lane B — config and model

### Task 704: typed `mcp_server` config (M)
- **Files.** `packages/config/src/interfaces/i-mcp-server-config.ts` and the six sibling interfaces (appendix 1 §A),
  spelled `IMcpOAuth…` as the code spells OAuth; `i-typescript-options.ts`; `index.ts` exports. No schema change
  (`enable_all_resources` is M9 740's, with M19's schema row).
- **Tests.** A type-level spec: every schema property under `mcp_server` has a typed member (walks
  `targetsSchema`); `pnpm typecheck`.
- **Commit:** `feat(config): type the mcp_server options (F31)`. **Depends on:** —.

### Task 705: typed `targets.cli` and method `mcp`/`cli` config (M)
- **Files.** `i-cli-target-config.ts`, `i-cli-go-sdk-options-config.ts`, `i-cli-publish-config.ts`,
  `i-cli-homebrew-publish-config.ts`, `i-resource-mcp-config.ts`, `i-method-mcp-config.ts`, `i-method-cli-config.ts`;
  `i-targets-config.ts`, `i-resource-config.ts`, `i-method-config.ts`; `target-schema-fragments.constant.ts`
  (`outputFormats as const`, `CliOutputFormatName`); `resources-config.schema.ts:133-140` (the method `cli.format`
  choice reuses `outputFormats`, so `jsonl` is accepted; U-8 resolved).
- **Tests.** The type-level spec extended to `targets.cli`, `resources.*.mcp`, `resources.*.methods.*.{mcp,cli}`;
  `it('accepts cli.format: jsonl on a method')`.
- **Commit:** `feat(config): type the CLI target and the method mcp and cli keys (F30, F31)`. **Depends on:** —.

### Task 706: `ISdkModel.typescriptTarget` and `IMcpServerModel` (L)
- **Files.** `packages/sdk-model/src/interfaces/i-typescript-target-model.ts`, `i-mcp-server-model.ts` and the four
  sibling models (appendix 1 §B); `i-sdk-model.ts`; `services/target-option-model.service.ts` (builds it beside
  `pythonTarget` and `goTarget`; defaults per appendix 1 §B; `targets.node.options.mcp_server` resolved through
  `nodeTargetSynonyms`); every `ISdkModel` literal in specs and spec-support
  gains `typescriptTarget: null` (typecheck-driven, why L).
- **Tests.** `target-option-model.acceptance.spec.ts`: `mcp_server: true` gives the defaults; the object form maps
  every key; `allowed_methods` unset gives `null`; absent `mcp_server` gives `mcpServer: null`;
  `it('reads mcp_server under targets.node')`; no golden changes.
- **Commit:** `feat(sdk-model): carry the TypeScript target and its MCP server options (F31)`. **Depends on:** 704.

### Task 707: `ISdkModel.cliTarget` and `IMethodModel.cli` (M)
- **Files.** `i-cli-target-model.ts`, `i-cli-go-sdk-dependency-model.ts`, `i-method-cli-model.ts`,
  `enums/cli-output-format.enum.ts`; `i-sdk-model.ts`, `i-method-model.ts`; `target-option-model.service.ts`,
  `method-config-read.service.ts`; the repository, slug and binary name resolved once, with M10 D209's derived defaults
  and `isProductionRepoDerived`, `isBinaryNameDerived` (R56; M10 795 and 820 read them, M10 793 raises the Note);
  `i-property-model.ts` `cliDataAliases` from `x-stainless-cli-data-alias` (`property-extension.service.ts`; the
  extension's catalogue row and honoured scope).
- **Tests.** Defaults (`edition` `cli.2025-10-08`, `isEnabled` true); every key mapped; `targets.cli` absent gives
  `null`; `it('derives the CLI repository from the Go repository and flags it')`; no golden changes.
- **Commit:** `feat(sdk-model): carry the CLI target and method cli options (F30)`. **Depends on:** 705, 706.

### Task 708: MCP exposure (M)
- **Files.** `i-mcp-exposure-model.ts` (method) extending `i-mcp-resource-exposure-model.ts` (resource); `i-method-model.ts`, `i-resource-model.ts`; `resource-mapping.service.ts`
  (inherit `false` and tags from ancestors; `tool_name` and `description` on methods). The keys stay
  `NotYetHonoured` until M9 lands its reader (key ownership F31); M8 carries them only.
- **Tests.** `it('carries mcp.tool_name and the resource tags to the method')`; `it('inherits mcp: false from the resource')`;
  `it('keeps mcp: true resources exposed')`.
- **Commit:** `feat(sdk-model): carry MCP exposure and per-tool metadata (F31, D171)`. **Depends on:** 705, 706.

### Task 709: target package directory and the MCP package entry (M)
- **Files.** `i-target-package-model.ts` (`directory`, `releaseAssetPattern`); `target-option-model.service.ts` (`.`
  and `null` for every existing entry; the MCP entry `{ target: 'typescript', directory: 'packages/mcp-server' }` per
  appendix 1 §B; M9 757 sets its `releaseAssetPattern`); `writer-kit/src/constants/target-package.constant.ts`; the two TypeScript
  test-file services that read `targetPackages` keep reading the root entry by `directory === '.'`.
- **Tests.** `it('lists the MCP package after the TypeScript package')`; existing publishing specs unchanged.
- **Commit:** `feat(sdk-model): name each target package's directory; list the MCP package (F31, F38)`.
  **Depends on:** 706.

---

## Lane C — targets (710 and 712 deleted: D169 is replaced by M9 D190)

### Task 734: the writer contract split (M)
- **Files.** `writer-kit/src/ports/target-writer.port.ts` (narrowed: `ownedPaths`, `isSdkJsonNeeded(model)`),
  `ports/sdk-target-writer.port.ts` (create), `isSdkTargetWriter` guard (appendix 1 §C); the TypeScript, Python and Go
  writers declare `ISdkTargetWriter`, `ownedPaths: null`, `isSdkJsonNeeded` (TypeScript: `mcpServer !== null`; Python,
  Go: `false`); core narrows its README, `api.md`, reserved-name and README-check paths with the guard;
  `tools/generate-support-matrix.mjs` accepts a writer with no profile. M20 1542 and 1543 give `ownedPaths` and
  `IScaffoldRule` their behaviour; M20 1544 adopts this task.
- **Tests.** `it('narrows a writer without a language profile')`; the support-matrix check with a stub profile-less
  writer; every existing golden byte-identical.
- **Commit:** `refactor(writer-kit): split the writer contract for non-SDK targets (F20, M20 S0)`. **Depends on:** —.

### Task 711: the Go naming subpath and the placement rule (M)
- **Files.** `packages/targets/go/src/naming.ts` and `package.json` `exports["./naming"]` (appendix 1 §F, the union
  list, each export confirmed first); `tools/check-file-placement.mjs` (one generic regex,
  `^@stainlex/target-[a-z]+/naming$`, from any `packages/targets/*/src/`); its spec. No TypeScript subpath (D190).
- **Tests.** `it('allows @stainlex/target-go/naming from a target')`; `it('refuses @stainlex/target-go from a target')`;
  `it('refuses @stainlex/sdk-json from a target')`; `it('still refuses any target from artefacts')`.
- **Commit:** `feat(target-go): a naming subpath for dependent targets (F20, D170)`. **Depends on:** —.
  M10 791 is removed: see M8 711.

### Task 713: `@stainlex/target-cli` scaffold (M)
- **Files.** `packages/targets/cli/` with M10 790's interface: `ICliModule { cliWriter; cliConformanceDriver }`,
  `createCliModule(modelNamingService, goToolchain?, repositoryDirectory?)`; a preview `CliWriter`
  (`ISdkTargetWriter`); `CliLanguageProfile` with `snippetLanguage: 'cli'` and a `renderSnippet` of
  `<binary> <resource> <method> --flag value`; `cliRefusalRegistry` exported empty (M10 793 fills its rows);
  `runtime/`, `conformance/`; registered in `createTargetModules().writers`; ship-assets; support matrix regenerated.
- **Tests.** Matrix check; `it('refuses a cli target without a go target')`; `it('keeps targets.cli a Warning that
  skips while preview')`; the CLI profile's snippet golden for the basic fixture.
- **Commit:** `feat(target-cli): scaffold the CLI target (F30)`. **Depends on:** 707, 711, 715, 734. M10 790 is
  removed: see M8 713.

---

## Lane D — snippets (714–715 here; 716, 717 on tasks 2)

### Task 714: move the call builder into `writer-kit` (L)
- **Files.** `writer-kit/src/services/method-call-render.service.ts`, `interfaces/i-method-call.ts`,
  `i-method-call-target.ts` (moved from `artefacts/src/services/readme-example-call.service.ts`,
  `interfaces/i-readme-example-call.ts`, which are deleted; convert once, no re-export shim); `ReadmeSnippetService.buildClientConstruction`
  moves with it as `ClientConstructionRenderService`; every artefacts caller and the Python README snippet service
  re-pointed.
- **Tests.** `it('writes the same README bytes for every fixture')` (TypeScript, Python, Go goldens and the README
  block check unchanged); the moved specs pass in their new package.
- **Commit:** `refactor(writer-kit): one method-call renderer for README and snippets (F34, F36)`. **Depends on:** —.

### Task 715: `CodeSnippetService` and `renderSnippet` (L)
- **Files.** `writer-kit/src/services/code-snippet.service.ts`, `test-value-literal.service.ts`,
  `interfaces/i-snippet-parts.ts`, `i-code-snippet-parts.ts`, `i-code-snippet-set.ts`, `i-named-snippet.ts`,
  `i-located-resource-method.ts`; `ports/language-profile.port.ts` (`snippetLanguage`, `renderSnippet`); the
  TypeScript, Python and Go profiles implement them (whole program, E-10); each `create*Module` exposes its
  `codeSnippetService` built with its own type reader; argument order per `schema-property-order.constant.ts`.
- **Tests.** Per-language snippet goldens for the basic fixture (a list, a create with a body, a paginated and a
  streamed method); `it('uses the README example values when the method has one')`;
  `it('derives required values when it has none')`; `it('writes nothing for document: false')`;
  `it('raises Test/ValueOmitted with detail when a required value cannot be derived')`.
- **Commit:** `feat(writer-kit): render a whole-program snippet per method and language (F36, D173)`.
  **Depends on:** 714.
