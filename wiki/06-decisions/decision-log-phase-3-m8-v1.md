---
title: Decision log — phase 3, M8 common modules
count: 13
date: 2026-12-24 (challenge round 2026-12-25)
---

# Decision log — phase 3, M8 common modules

These are the decisions about **stainlex**, the open-source SDK generator with the full functionality of Stainless and
native `stainless.yml` migration, for milestone M8 v2: the seams every phase 3 feature builds on
([M8 common design](../07-implementation/phase-3/m8-common-design-v2.md)). They continue after D166
([decision log — phase 3, planning pack v2](decision-log-phase-3-v2.md)); D180 onwards belong to M19.

**Every entry was ruled overnight on 2026-12-24 by delegation**: the maintainer, asleep, delegated each open decision
to the planning controller, to be ruled for the scalable long-term option, Stainless parity first, convert once, one
generic seam, reuse, the standard tool, and least brain work (P11). Each is **ruled, pending the maintainer's
review**, and may be overturned. Each says what it costs if wrong.

### D167 — M8 v2 is seams, snippets, SDKJSON and the renumber; observed pages move to the features

The v1 evidence workstream (pins, observed pages, build-vs-buy) is dropped from M8: stage 1 pinned 14 references and
wrote the competitor research. Each feature design owns the observed shape it builds (M9 the MCP server, M10 the CLI,
M20 the docs site). **Cost if wrong.** Low: a feature re-reads a pin it needs.

### D168 — Phase renumber and 49 features (updates D129)

Phase 3: F30, F31, F36, F45, F47, F48, F49. Phase 4: F43, F44 (v1.0 is phases 1–4). Phase 5: F24–F28, F32. Phase 6:
F29, F33. The feature count is 49. D129's carry-over table applies unchanged (its phase 4 items stay phase 4; D115's
Deno row stays phase 3). D129 was proposed and never applied; this ruling replaces its table. **Cost if wrong.** Low:
mechanical, behind `check-phase-gate.py` and the key-ownership check.

### D169 — The MCP server is its own target, hosted in the TypeScript output

`@stainlex/target-mcp` is a separate target package whose writer declares `hostTarget: 'typescript'` and writes
`packages/mcp-server` inside the TypeScript SDK's output, through a generic hosted-target seam in `writer-kit` and
core. It is selected iff TypeScript is selected and the model enables `mcp_server`, so no new key exists. It owns its
refusal registry, support-matrix row and conformance driver. Rejected: writing it inside `target-typescript` (v1),
which mixes F31 into F21's package and line budget. **Cost if wrong.** Medium: folding it back is a package move.

**Dated note, 2026-12-25 (challenge round): REPLACED by M9 D190.** The MCP server is a module of `@stainlex/target-typescript`; the hosted-target seam and tasks 710 and 712 are deleted, and task 727 builds the module skeleton. One consumer, and the output swap, check order and skip patch already work inside the TypeScript writer.

### D170 — Dependent targets read their host's names through `@stainlex/target-<x>/naming`

One placement rule: any target may import a target's `./naming` subpath, never its root. TypeScript and Go both
export one. Rejected: per-target exceptions. **Cost if wrong.** Low.

**Dated note, 2026-12-25: revised.** The generic rule stays; only Go exports `./naming` (the union of M8 and M10 791's names, each confirmed in code); TypeScript needs none under D190. M10 791 is removed.

### D171 — The SDK model carries MCP exposure and per-tool metadata

`IMethodModel.mcp` and `IResourceModel.mcp` hold `isExposed`, `tags`, `toolName` and `description`. Stainless removed
per-endpoint tools on 2025-12-18 (research, "History of the tool design"), so the first draft of this ruling made the
per-tool keys warn; reconciled with M9, whose run-time endpoint tools and filter (D198, D199) read them, and with M19,
which maps Speakeasy's and Fern's MCP extensions onto them, they are carried. Whether `mcp: false` removes a method
from the generated registry upstream is UNCONFIRMED (U-3); stainlex removes it. **Cost if wrong.** Low: if M9 drops
endpoint tools, the keys become warnings.

**Dated note, 2026-12-25: revised (names).** `method.mcp: IMcpExposureModel` extends `resource.mcp: IMcpResourceExposureModel { isExposed; tags }`; a resource carries no tool name.

### D172 — One Stainless-compatible SDKJSON, built in core (supersedes D131)

Stainlex writes SDKJSON, the SDK description Stainless's docs platform reads, written fresh from its MIT consumers
(docs-platform `5ae2b1f9`); the `@stainless/sdk-json` package declares no licence, so its types are described, never
copied. Its interfaces and the docs-search projection (mux-ts `local-docs-search.ts`) live in `writer-kit`, so targets
may read them; its builder, `packages/sdk-json`, runs in core because only core holds every target's snippet
renderer. Core hands the document to writers that declare `readsSdkJson` (the MCP target, M20's docs target) through
`ITargetWriterContext.sdkJson`; M11 calls `buildSdkJson` in-process (reconciled with M20's seams S1, S2). Per-language declarations are a profile port M20 fills. D131's
`packages/docs-index` is not built. **Cost if wrong.** Medium: field gaps show as docs-ui rendering gaps.

**Dated note, 2026-12-25: revised.** `ISdkJson.docs.languages` is written (docs-ui routes by it, `routing.ts:197,221`); the static `readsSdkJson` becomes `isSdkJsonNeeded(model)` on the base writer (task 734); `ICoreModule.buildSdkJson` is dropped (M11 needs none).

### D173 — One code-snippet renderer in `writer-kit`

`CodeSnippetService` over `ILanguageProfile` (one new member, `renderSnippet`) renders a whole-program snippet per
method and language; values come from the README example, else the test-value deriver; curl comes from a model-only
`HttpSnippetService`. README's call builder moves into it, converted once with byte-identical README output. Each
target module builds its own instance; core collects them. PowerShell waits for M20. **Cost if wrong.** Medium: the
README byte gate protects shipped output.

### D174 — `x-stainless-snippets` and `x-stainless-examples` take effect

A hand-written snippet replaces the generated default for its language verbatim (F36 acceptance 4); each example adds
a `custom:<title>` snippet per language it carries and a `custom:<title>` HTTP snippet response. This closes the P1
gap of both extensions being carried since task 20 (D31) and read by nothing. **Cost if wrong.** Low: the `custom:`
naming is UNCONFIRMED (U-5).

### D175 — Phase 3 library pins (stack decisions v7)

`@modelcontextprotocol/sdk` 1.32.3 (one pin for the generated server and `apps/cli`; reconciled with M11 D216),
`@valtown/deno-http-worker` 0.0.21, `fuse.js` 7.1.0, `minisearch` 7.2.0, Deno 2.9.8 (S17, reused for stainlex's
checks), and the Go CLI modules of `stainless-api-cli`. Rule: the newest version a Stainless-vintage pin resolves,
raised to the newest patched release on the same major line when a security fix exists (the MCP SDK: Stainless pins
`^1.26.0` and `^1.27.1`, and 1.32.3 sits inside both ranges). MCP SDK v2 (`@modelcontextprotocol/server`)
is one later conversion for both consumers. [Stack decisions v7](../07-implementation/stack-decisions-v7.md).
**Cost if wrong.** Medium: a v2 move touches M9 and M11.

**Dated note, 2026-12-25: revised.** The pin splits by role: generated server on v1 `^1.32.3` (seeded exact, versions in one target-typescript constant, `mcpServerDependencies`); stainlex's own code on v2 `@modelcontextprotocol/server` and `client` 2.6.0; S22 dropped; the v2-conversion trigger recorded. All in [stack decisions v8](../07-implementation/stack-decisions-v8.md); v7 is not edited.

### D176 — The generated server's checks reuse the monitor's pinned Deno

S17, `pnpm seed:deno` and `ToolchainKind.deno` serve as the toolchain for checking and conformance-testing the
generated MCP server. The monitor's sandbox code never ships into output: generated runtime files follow Stainless's
`@valtown/deno-http-worker` shape. **Cost if wrong.** Low.

**Dated note, 2026-12-25: upheld, reworded.** The monitor's module is never imported into output; the generated stdio runner is a fresh runtime template on the same mechanism (M9 D192(c)).

### D177 — One conformance harness for MCP and CLI

`IConformanceDriver` gains `buildTarget` and `dependencyTargets`. The `mcp` driver builds `typescript` with
`mcp_server: true` and drives the `execute` tool; the `cli` driver stages `go` beside it and runs the built binary.
Both keep the existing input and report schema. **Cost if wrong.** Low.

**Dated note, 2026-12-25: revised.** The CLI command map and the MCP driver manifest are written by each driver's `files(model)`, never into customer output; the `mcp` driver ships from target-typescript.

### D178 — A hosted package shares its host's version and release

`ITargetPackageModel.directory`; the MCP package is a second npm entry; release-please extra-files bump its
`package.json` and `manifest.json`; one publish job loops the released paths with `contents: write` only when a
release asset is uploaded; differing `mcp_server.publish.release.*` values raise `Config/KeyNotApplicable`. This is
SAPI's observed shape. **Cost if wrong.** Low: independent versions later are additive.

**Dated note, 2026-12-25: revised.** The MCP entry is `{ target: 'typescript', directory: 'packages/mcp-server' }`; `ITargetPackageModel.releaseAssetPattern` triggers `contents: write`; `Config/KeyNotApplicable` is M9 740's alone.

### D179 — The hosted-name guard bans Stainless's service hosts in generated output

In `--sdk-output` mode the guard bans `api.stainless.com`, `stlmcp.com` and `vscode.stainless.com`, the hosts the
generated defaults called before the shutdown, and, for docs output, `stldocs.app`, `@stainless/sdk-json` and
`@stainless-api/docs` (M20's request). Bare `stainless.com` stays allowed, so a user's own `homepage` value
needs no exemption logic (v1's config-file exemption is dropped). **Cost if wrong.** Low.

**Dated note, 2026-12-25: revised.** One `hostedIdentifiers` list for every `--sdk-output` scan (no docs mode); `@stainless-api/docs`, not the scope, because a real config uses `@stainless-api/` as its own.

---

## Challenge round outcome (2026-12-25)

The challenger's review (`.superpowers/sdd/p3-plans-v2/m8-challenge.md`) gave 5 UPHOLD, 7 REVISE and 1 REPLACE, and
reconciled 34 seams across M9, M10, M11, M19 and M20. Every verdict is accepted; none is rebutted.

| D# | Verdict | Outcome | Pages changed |
|---|---|---|---|
| D167 | UPHOLD | Unchanged | — |
| D168 | UPHOLD | Unchanged | — |
| D169 | REPLACE | M9 D190: MCP module in target-typescript; 710, 712 deleted; 727 builds the skeleton (absorbs M9 741) | design §0, §2, §2.1, §6, §8; appendix 1 §C–§F; plan; tasks 2 |
| D170 | REVISE | Go-only subpath, union export list; M10 791 removed | design S-7; appendix 1 §F; plan 711 |
| D171 | REVISE | Exposure types split (resource and method) | appendix 1 §B; plan 708 |
| D172 | REVISE | `docs.languages`; `isSdkJsonNeeded(model)` (734); no `buildSdkJson` | design §2.3; appendix 1 §C, §D; appendix 2 §B; tasks 2 718, 720 |
| D173 | UPHOLD | JSDoc note separating `ICodeSnippetSet` from `ICodeSnippetModel` | appendix 1 §C |
| D174 | UPHOLD | Unchanged; U-5 stays with M20 | — |
| D175 | REVISE | Split by role; S22 dropped; trigger; one dependency constant (702) | stack v8; plan 702 |
| D176 | UPHOLD | Wording only | this log |
| D177 | REVISE | Driver-written data files | design §2.4; appendix 1 §E; tasks 2 723, 728 |
| D178 | REVISE | `target: 'typescript'`; `releaseAssetPattern`; no `KeyNotApplicable` in 725 | design §2.5; appendix 1 §B; plan 709; tasks 2 725 |
| D179 | REVISE | One identifier list | design §0; tasks 2 726 |

**Missing rulings taken (challenge Part 3):** the writer contract split is M8 734; the CLI's cross-repo release
order is M10 833's; the CLI's derived repository and binary are resolved once in the model (707); the method
`cli.format` reuses `outputFormats` (705); `targets.node` is resolved in 706; stainlex-own CLI codes use `CLI/`
(suggest-and-confirm, 731). Open for the maintainer: whether an imported spec's `x-codeSamples` feeds SDKJSON or
raises `Import/PartialMapping`.
