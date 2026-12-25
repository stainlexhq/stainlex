---
title: M8 common modules plan, tasks 2 (v2) — tasks 716–733, lanes, cross-milestone seams, estimate
version: 2
status: draft 2026-12-24, challenge round applied 2026-12-25; awaiting the maintainer's review
milestone: M8
---

# M8 common modules plan, tasks 2

This page continues the [M8 common plan](m8-common-plan-v2.md) for **stainlex**, the open-source SDK generator with
the full functionality of Stainless and native `stainless.yml` migration. The global constraints and review focus
there apply to every task here. Signatures: [appendix 1](m8-common-design-appendix-v2.md). Task 734 (the writer
contract split) is on the plan page, lane C.

---

## Lane D — snippets (continued)

### Task 716: curl snippets (M)
- **Files.** `writer-kit/src/services/http-snippet.service.ts`, `wire-name.test-value-type-reader.ts`; `index.ts`.
  The URL is the default environment's base URL plus the path with path values filled; query in the URL; headers
  from the method's security alternatives with credentials as `$<read_env>` (`-H 'Authorization: Bearer $X'`,
  `-u "$ID:$SECRET"`); a JSON body as `-d` pretty-printed in shared field order; multipart as `-F`. PowerShell is M20
  1571 (U-4).
- **Tests.** Curl goldens for bearer, basic, header-key and query-key schemes, a path parameter, a multipart upload;
  `it('never writes a literal credential')`.
- **Commit:** `feat(writer-kit): curl snippets from the SDK model (F36)`. **Depends on:** 715.

### Task 717: snippets are type-checked (M)
- **Files.** `writer-kit/src/ports/sdk-target-writer.port.ts` (`snippetCheckCommand`, `buildSnippetCheckFiles` on
  `ISdkTargetWriter`, mirroring `readmeCheckCommand`); the TypeScript, Python and Go writers implement them;
  `core/src/services/readme-block-check.service.ts` runs them in the target's check (no new checker); a process spec
  `test/process/snippet-type-check.process.spec.ts` over the basic fixture (M20 S6).
- **Tests.** TypeScript `tsc`, Python pyright and `go vet` pass on every generated snippet offline from the seeded
  caches; a deliberately broken snippet fails with detail naming the method.
- **Commit:** `test(core): type-check generated snippets like README examples (F36)`. **Depends on:** 715, 716, 734.

## Lane E — SDKJSON

### Task 718: SDKJSON types and `@stainlex/sdk-json` (L)
- **Files.** `writer-kit/src/interfaces/i-sdk-json*.ts` incl. `i-sdk-json-docs.ts` (`ISdkJson.docs.languages`: the
  configured snippet languages plus `http`) and `enums/sdk-json-security-scheme-type.enum.ts` (appendix 1 §D, flat
  files targets read); `writer-kit/src/ports/sdk-json-declaration-writer.port.ts` and the optional `declarationWriter`
  profile member (M20 1570 implements); `packages/sdk-json/` (package, `tsconfig`s, `src/sdk-json.module.ts`
  `createSdkJsonModule`, `services/sdk-json.service.ts`, `services/stainless-path.service.ts`). Field sources:
  appendix 2 §B. Split services to stay under 300 lines (resources, snippets, responses, metadata).
- **Tests.** `it('keys every snippet by a stainlessPath the docs UI parses')` (DP's pattern, E-16, as a test regex with
  citation); `it('lists every configured language and http in docs.languages')`; `it('writes the same bytes on two
  runs')`; `it('keeps resources in model order')`; `it('adds $shared for shared models')`; `it('writes decls only for
  a profile with a declaration writer')`.
- **Commit:** `feat(sdk-json): build a Stainless-compatible SDKJSON from the SDK model (F45, D172)`.
  **Depends on:** 715, 716.

### Task 719: the docs-search projection (M)
- **Files.** `writer-kit/src/services/docs-search.service.ts`, `interfaces/i-docs-search-method-entry.ts`,
  `i-docs-search-language-entry.ts`, `i-docs-search-readme-entry.ts` (appendix 1 §D).
- **Tests.** Field-for-field against E-9 for a two-language fixture; `it('drops methods with mcp: false')`;
  `it('fills perLanguage from the snippets, http from curl')`; `it('lists one readme entry per language')`.
- **Commit:** `feat(writer-kit): project SDKJSON onto docs-search entries (F31)`. **Depends on:** 718, 708.

### Task 720: core builds SDKJSON when a writer needs it (M)
- **Files.** `writer-kit/src/interfaces/i-target-writer-context.ts` (`sdkJson: ISdkJson | null`);
  `core/src/services/sdk-json-build.service.ts` (collects the configured targets' `snippetSources` and README text;
  builds once per build when any selected writer's `isSdkJsonNeeded(model)` is true); `target-build.wiring.ts`
  (`snippetSources`), `target-build.service.ts` (sets the context). No `ICoreModule.buildSdkJson` (no consumer).
  M20 1545 is removed: see M8 720.
- **Tests.** `it('builds SDKJSON only when a selected writer needs it')` (a TypeScript build without `mcp_server`
  builds none); `it('passes null to writers that do not need it')`; no existing golden changes.
- **Commit:** `feat(core): build SDKJSON once for the writers that need it (F31, F45)`. **Depends on:** 718, 734.

### Task 721: `x-stainless-snippets` and `x-stainless-examples` take effect (S)
- **Files.** `honoured-extensions.constant.ts` JSDoc (task 20's "carried only" line for the two extensions now names
  SDKJSON); `carried-extension.service.ts` JSDoc; dated notes on F8 and F36; acceptance specs in `sdk-json`.
- **Tests.** `it('keeps x-stainless-snippets text verbatim')` (F36 acceptance 4);
  `it('adds a custom:<title> snippet and snippet response per example')`.
- **Commit:** `feat(sdk-json): hand-written snippets and examples take effect (F8, F36, D174)`. **Depends on:** 718.

## Lane F — drivers, Deno, release, guard

### Task 722: driver seam in the harness (M)
- **Files.** `writer-kit/src/ports/conformance-driver.port.ts` (`buildTarget?`, `dependencyTargets?`);
  `packages/conformance/src/services/conformance-runner.service.ts` and the fixture overlay (write and build
  `buildTarget`; stage each dependency target beside the driver's own with its same-named build variant, else
  `ConformanceBuildVariantUnknownException`).
- **Tests.** Stub drivers: `it('builds typescript for a driver keyed mcp')`; `it('stages go beside a cli driver')`;
  `it('refuses an unknown dependency variant')`; the TypeScript, Python and Go conformance specs unchanged.
- **Commit:** `feat(conformance): drivers name a build target and dependency targets (F20, D177)`. **Depends on:** —.

### Task 723: driver protocol types (M)
- **Files.** `writer-kit/src/interfaces/i-cli-command-map.ts`, `i-cli-command-entry.ts`, `i-cli-flag-entry.ts`,
  `i-mcp-driver-manifest.ts`, `i-mcp-scenario-step.ts` (M9 design 2 §1 S-5's fields), `enums/cli-body-input.enum.ts`,
  `mcp-driver-transport.enum.ts`. Types only: each driver writes its file from `files(model)` (M10 817's
  `cli-command-map.json`, M9 762's manifest), never into customer output.
- **Tests.** A mirrored-types spec harness case with a stub template.
- **Commit:** `feat(writer-kit): CLI and MCP driver protocol types (F30, F31)`. **Depends on:** 722.

### Task 724: Deno for checking the generated server (S)
- **Files.** `core/src/constants/external-toolchains.constant.ts` (the Deno hint names `pnpm seed:deno` and the
  install URL; the `stainlex monitor setup` line stays for monitor users); `toolchain.service.ts` falls back to the
  seeded `.cache/deno/` binary as the monitor does. `denoPins` 2.9.8 is the one Deno source (M9 D192).
- **Tests.** `it('finds the seeded Deno with no PATH entry')`; `it('names the seed command when Deno is missing')`.
- **Commit:** `feat(core): the generated MCP server's checks reuse the pinned Deno (F31, D176)`. **Depends on:** —.

### Task 725: multi-package npm publish (M)
- **Files.** `packages/release/src/services/npm.registry-publisher.ts` (every npm package of `targetPackages`, the
  released paths in `directory` order; `contents: write` only when a package has a `releaseAssetPattern`);
  `release-reference.spec-support.ts`; an extra-file spec bumping `packages/mcp-server/package.json` and
  `manifest.json`. `Config/KeyNotApplicable` for release keys is M9 740's, not here.
- **Tests.** `it('publishes . and packages/mcp-server')`; `it('keeps contents: read without a release asset')`;
  `it('bumps the MCP package version with the SDK')`; existing single-package goldens unchanged.
- **Commit:** `feat(release): publish every npm package of the SDK repo (F38, F39, D178)`. **Depends on:** 709.

### Task 726: one hosted-identifier list (S)
- **Files.** `tools/check-no-hosted-stainless.mjs` `hostedIdentifiers` gains `api.stainless.com`, `stlmcp.com`,
  `vscode.stainless.com`, `stldocs.app`, `@stainless/sdk-json`, `@stainless-api/docs`, one list for every
  `--sdk-output` scan; its spec; F31 and F45 acceptance get a dated note. M20 1558 keeps only its runtime-tree scan.
- **Tests.** `it('bans stlmcp.com in SDK output')`; `it('allows a user homepage on stainless.com')`;
  `it('allows a user package scope @stainless-api/')` (the real config fixture); every fixture SDK clean.
- **Commit:** `feat(tools): ban Stainless's hosted service identifiers in generated output (P8, D179)`.
  **Depends on:** —.

## Lane C — dependency targets (continued)

### Task 733: dependency targets in core (M)
- **Files.** `core/src/services/dependency-target.service.ts` (create: a dependency's `excludedTargets` and skipped
  members cascade to the dependent's model copy before inspect, `targetDependencies` `cli → go`; dependencies are
  written first); `writer-kit/src/interfaces/i-check-config-context.ts` (`resolveDependencyOutputPath`),
  `i-dependency-release.ts`, `i-target-writer-context.ts` (`dependencyReleases`: `version` from the dependency output's (2026-12-25, R35: `build` never reads the Go repo's release manifest, which G41 keeps out of the output; at build time `version` comes from `go_sdk_version` or the U-8 default, and M10 833 fills `version` and `goSumLines` at release.)
  release manifest, `goSumLines` empty in `build`; M10 833 fills them in action release mode).
- **Tests.** `it('leaves out of the CLI a method the Go SDK skips')`; `it('resolves the Go output path for the CLI
  check')`; `it('gives the CLI the released Go SDK version')`; no change for a target without dependencies.
- **Commit:** `feat(core): dependent targets follow their dependency's skips and release (F20, F30)`.
  **Depends on:** 707, 734.

## Lane G — CI and timing

### Task 729: CI prepared, not run (S)
- **Files.** `.github/workflows/ci.yml`: cache keys from `seedCacheKeyInputs` (incl. `mcpServerDependencies`) and the
  Go seed; `setup-deno` pinned to S17; the skeleton e2e (727, 728) in an existing shard. `ci-e2e-shards.spec.ts`.
- **Commit:** `ci: cache the phase 3 seeds; run the M8 skeletons in a shard`. **Depends on:** 702, 703, 727, 728.

### Task 730: timing (S)
- **Do.** Time `pnpm check` and `check:matrix` before and after the lane merges; anything adding more than 10 % to
  `pnpm check` moves to `check:matrix`. Record on the proof page. **Depends on:** 727, 728.

## Lane H — skeletons and close

### Task 727: the MCP module skeleton in target-typescript (L; absorbs M9 741)
- **Do.** `packages/targets/typescript/src/typescript-mcp.module.ts` and a stub `services/mcp-server-writer.service.ts`;
  the TypeScript writer appends `packages/mcp-server/**` only when `typescriptTarget.mcpServer` is non-null
  (`package.json` from `mcpServerDependencies`, `tsconfig.json`, `src/index.ts` registering `execute` and
  `search_docs` over stdio with stub handlers, and `src/docs-index.json` from `context.sdkJson` through
  `DocsSearchService`); `test/support/mcp-stdio-session.mts` (`createMcpStdioSession`, appendix 1 §E) on
  `@modelcontextprotocol/client` 2.6.0, settling U-10 (fallback: v1 1.32.3 in that one file).
- **Tests.** `test/e2e/mcp-skeleton.e2e.spec.ts`: TypeScript output byte-identical without `mcp_server`; with it,
  `tsc` passes offline from 702's seed and the shared client lists the two tools. M9 742 builds on this.
- **Commit:** `feat(target-typescript): MCP server module skeleton over stdio (F31)`.
- **Depends on:** 702, 706, 709, 720, 722, 723, 724, 734.

### Task 728: CLI walking skeleton (M)
- **Do.** `targets.cli` on the basic fixture: the preview `CliWriter` writes one command for one method; a skeleton
  `cli` driver writes `cli-command-map.json` from its `files(model)`; `go build` and `go vet` pass from 703's seed;
  the driver passes one `await` scenario against the scripted mock offline.
- **Tests.** `test/e2e/cli-skeleton.e2e.spec.ts`. **Commit:** `test(target-cli): walking skeleton, one command (F30)`.
- **Depends on:** 703, 713, 722, 723.

### Task 731: names to confirm (S)
- **Files.** `wiki/07-implementation/phase-3/m8-common-names-to-confirm-v2.md`: each new public name with one
  alternative: `ISdkTargetWriter`; `isSdkJsonNeeded` / `hasSdkJsonInput`; `releaseAssetPattern`;
  `isProductionRepoDerived`, `isBinaryNameDerived`; `IMcpOAuth…` and `allowedMethodPatterns`; `IMcpResourceExposureModel`;
  `sdk-json` / `sdk-description`; `IDependencyRelease`; `CLI/` for stainlex-own CLI codes; the `goPhase3Owner` rename.
- **Commit:** `docs(wiki): M8 names to confirm`. **Depends on:** 718, 734.

### Task 732: proof and close (M)
- **Do.** `wiki/07-implementation/phase-3/m8-common-proof-v2.md`: every design §8 gate row with its command and
  output; the self-review against appendix 1; `pnpm check` on the integration tip; `verify-wiki` once (`timeout 900`).
  The controller opens the draft PR; the maintainer signs. **Depends on:** all of 700–734.

---

## Lanes and order

The phase cap is 12 lanes with at most 5 heavy at once; M19 runs beside M8 in the same cap.

| Lane | Tasks, in order | Heavy | Starts |
|---|---|---|---|
| A wiki | 700, 701, 731 | no | at once |
| B config and model | 704, 705, 706, 707, 708, 709 | yes | at once |
| C targets | 734, 711, 713 (after 707, 715), 733 (after 707) | yes | at once |
| D snippets | 714, 715, 716, 717 (after 734) | yes | at once |
| E SDKJSON | 718 (after 716), 719, 721, 720 (after 734) | yes | after D's 716 |
| F drivers and release | 722, 723, 724, 726, 725 (after 709) | no | at once |
| G seeds and CI | 702, 703, then 729, 730 | no | at once |
| H skeletons and close | 727, 728, 732 | yes (727, 728) | after B, E, F |

Seven M8 lanes; four heavy at peak (B, C, D, E). E starts when D's heavy peak (714, 715) ends, so with M19's one
heavy lane the total never exceeds five.

**Critical path:** 714 (L) → 715 (L) → 716 (M) → 718 (L) → 719 (M) → 720 (M) → 727 (L) → 732 (M). 734 (M) starts at
once and must land before 720; the B chain (704 → 706 → 709) joins at 727. **Estimate:** 28–42 agent hours.

---

## Cross-milestone seams

Feature milestones depend on M8 only through these tasks. Removed duplicates read "see M8 NNN" on their own plans.

| M8 task | Seam | M9 (740–789) | M10 (790–839) | M11 (840–869) | M20 (1540–1599) | M19 (1500–1539) |
|---|---|---|---|---|---|---|
| 700 | phases, 49 features | ✓ | ✓ | ✓ | ✓ | ✓ |
| 702 | `mcpServerDependencies`; v2 test client | 753, 759 | — | — | — | — |
| 703 | Go CLI seeds | — | ✓ | — | — | — |
| 704, 705 | typed config, method `jsonl` | 740 | 808 | — | — | shares files; merges after |
| 706, 708, 709 | MCP model, exposure, package, release asset | 743, 745, 757 | — | — | 719 via SDKJSON | — |
| 707 | CLI model, derived names, data aliases | — | 793, 795, 807, 820 | — | — | merges after (extension constants) |
| 711 | Go naming subpath | — | 792, 794 (791 removed) | — | — | — |
| 713 | `target-cli` scaffold | — | 793, 811, 817 (790 removed) | — | — | — |
| 734 | writer contract split, `isSdkJsonNeeded` | TypeScript writer | CLI writer | — | 1542, 1546, 1556 (1544 adopts) | — |
| 715–717 | snippets, snippet check | tool text | `--help` examples | — | 1565, 1571 | — |
| 718–721 | SDKJSON, docs search, delivery, overrides | 750 | — | — | 1548, 1552, 1557, 1570 (1545 removed) | — |
| 722, 723 | driver seam and types | 762 | 817 | — | — | — |
| 724 | Deno | 747, 749 | — | — | — | — |
| 725 | publish | 757 (740 owns `KeyNotApplicable`) | — | — | — | — |
| 726 | hosted-identifier list | 761 | 824 | — | 1558 (runtime tree only) | — |
| 727 | MCP module skeleton, shared stdio client | 742 (741 removed), 762 | — | 854 | — | — |
| 733 | dependency targets | — | 795, 810, 812, 815, 833 | — | — | — |
