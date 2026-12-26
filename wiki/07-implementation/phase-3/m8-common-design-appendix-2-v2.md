---
title: M8 common modules design appendix 2 (v2) — evidence, U-rows, SDKJSON field map, renumber list
version: 2
status: draft 2026-12-24, awaiting the maintainer's review
milestone: M8
---

# M8 common modules design, appendix 2: evidence, U-rows, SDKJSON map, renumber

This page continues the [M8 common design](m8-common-design-v2.md) and [appendix 1](m8-common-design-appendix-v2.md)
for **stainlex**, the open-source SDK generator with the full functionality of Stainless and native `stainless.yml`
migration. It holds the evidence behind every Stainless shape M8 v2 relies on (§A), the SDKJSON field map (§B) and
the renumber's file list (§C).

---

## A. Evidence

### A.1 The pins and their provenance

All files read from `test/reference/.cache/<pin>-source/` on 2026-12-24, hashes verified by the stage 1 fetch.
Citations are `path:line@sha7`, paths relative to `packages/mcp-server/` for the MCP pins.

| Key | Pin | Vintage and author | Admissible for |
|---|---|---|---|
| SAPI | `stainless-api-typescript-f3767175` (`f376717`, release 0.5.0, 2026-03-02) | Stainless Bot | every MCP shape |
| RUN | `runloop-api-client-ts-0920ed35` (`0920ed3`) | `options.ts` last touched by `stainless-app[bot]` 2026-03-18 | every MCP shape of that vintage |
| MUXH | `mux-ts-39adf9c0` (`39adf9c`, 2026-12-21) | Mux's own pipeline since 2026-08-10, Stainless-derived, banner kept | shapes that SAPI or RUN also show, and the local docs-search record (the feature is Stainless's, from 2026-03-27, MT history) with a provenance note |
| CG | `coingecko-typescript-463588d1` (`463588d`) | `stlc-bot` after 2026-07 | agreement rows only |
| DP | `docs-platform-5ae2b1f9` (`5ae2b1f`) | Stainless, MIT | SDKJSON consumers |
| STLCLI | `stainless-api-cli-7840ca61` (`7840ca6`) | Stainless, mixed with hand-written commands | `go.mod` library versions |
| CCLI, LCLI, MCLI | `courier-cli-073a3adb`, `llama-parse-cli-1053fc40`, `mercury-cli-0de71ea3` | three organisations | library agreement |

openai-go `e75e3aaf` (Castiron) is not used.

### A.2 Cited shapes

| # | Shape | Citation | Agreement |
|---|---|---|---|
| E-1 | The MCP package is `packages/mcp-server` with its own `package.json`, `bin` `mcp-server` | SAPI `package.json:2-3,49-51@f376717` | RUN, MUXH, CG |
| E-2 | Two tools, `execute` and `search_docs` | SAPI `src/code-tool.ts:68`, `src/docs-search-tool.ts:14@f376717` | RUN, MUXH, CG (research "Tool design") |
| E-3 | Code tool scripts define `async function run(client)` | SAPI `src/code-tool.ts:31`, `src/code-tool-worker.ts:234@f376717` | MUXH |
| E-4 | The methods registry: `clientCallName`, `fullyQualifiedName`, `httpMethod`, `httpPath` | SAPI `src/methods.ts:5-10@f376717` | RUN, MUXH |
| E-5 | Allowed and blocked methods are regexes tested with `RegExp.test` on the dotted name (a search, not a full match) | SAPI `src/methods.ts:147-182@f376717` | MUXH |
| E-6 | Deno via `@valtown/deno-http-worker`, `deno` on `PATH` first, then `node_modules/deno` | SAPI `src/code-tool.ts:6,190-204@f376717` | RUN; MUXH declares `deno` as an optional dependency (`package.json:85-87@39adf9c`) |
| E-7 | Dependencies: `@modelcontextprotocol/sdk` `^1.26.0`, `@valtown/deno-http-worker` `^0.0.21`, `fuse.js` `^7.1.0`, `typescript` 5.8.3 | SAPI `package.json:34-44@f376717` | RUN `^1.27.1` resolved 1.27.1 (`yarn.lock:791-793@0920ed3`), 0.0.21 (`:1200-1202`), fuse.js 7.1.0 (`:2253-2255`); MUXH `^1.32.0`, `^3.0.0`; CG `^1.30.0` |
| E-8 | Local docs search uses `minisearch` | MUXH `package.json:47@39adf9c`, `src/local-docs-search.ts:3` | CG `package.json:44@463588d`; absent in SAPI and RUN (both predate 2026-03-27) |
| E-9 | The embedded docs-search record (`name`, `endpoint`, `httpMethod`, `summary`, `description`, `stainlessPath`, `qualified`, optional `params`, `response`, `markdown`, `perLanguage{method?, example?}`) | MUXH `src/local-docs-search.ts:8-25,52@39adf9c` | none pinned at Stainless vintage (U-1) |
| E-10 | A snippet is a whole program in README form (TypeScript: import, client with "This is the default and can be omitted", call; Go: `package main`; curl with headers and `-d`) | MUXH `src/local-docs-search.ts:86-140@39adf9c` | the TypeScript README form stainlex already writes |
| E-11 | One release package; extra-files bump `packages/mcp-server/package.json` and `manifest.json` `$.version` | SAPI `release-please-config.json:62-75@f376717` | isaacus `3c85fd3` (v1 design) |
| E-12 | `scripts/build` builds every `packages/*` after the root | SAPI `scripts/build:52-57@f376717` | isaacus |
| E-13 | One publish job with `contents: write`, `paths_released` `.` and `packages/mcp-server`, then the `.mcpb` upload | SAPI `.github/workflows/publish-npm.yml:19-20,46-48,51-53@f376717` | isaacus |
| E-14 | The SAPI MCP package depends on the SDK by `workspace:*` (a pnpm workspace) | SAPI `package.json:32@f376717` | RUN, MUXH, CG are yarn SDKs with their own `yarn.lock` |
| E-15 | MCPB manifest `dxt_version` 0.2, `server` block | SAPI `manifest.json:2,16@f376717` | MUXH |
| E-16 | SDKJSON addressing: `stainlessPath` pattern `(resource) R( > ((method) M\|(model) X))?` | DP `packages/docs-ui/src/routing.ts:61-62@5ae2b1f` | MUXH E-9 uses the same form |
| E-17 | Snippet keys `<language>.default`, `http.curl`; per method `default` plus `custom:<name>`; a `custom:default` wins | DP `packages/docs-ui/src/contexts/docs.tsx:43-70@5ae2b1f` | DP `components/snippets.tsx:116-133` |
| E-18 | A snippet value is `{ content }`; `snippets`, `decls` keyed by `stainlessPath`; `security_schemes` a list | DP `packages/docs-ui/src/spec.ts:126-153@5ae2b1f` | DP `docs-search/src/indexer.ts:78,153` |
| E-19 | `snippetResponses.http[stainlessPath]` | DP `packages/docs-ui/src/contexts/docs.tsx:81`, `markdown/utils.ts:43@5ae2b1f` | — |
| E-20 | Go CLI libraries: `urfave/cli/v3` v3.6.2, `urfave/cli-docs/v3` v3.1.0, `charmbracelet/bubbletea` v1.3.10, `tidwall/gjson` v1.18.0, Go 1.25 | STLCLI `go.mod:3,7,20,23-24@7840ca6` | CCLI, LCLI, MCLI: v3.3.2, alpha6, v1.3.6, v1.18.0 (`go.mod:7-18`) |
| E-21 | The hosted defaults: `stainless-sandbox` code mode, `stainless-api` docs search, `vscode.stainless.com` deeplinks | research [mcp-stainless](../../03-competitor-reference/mcp-stainless.md) "What changed" 2–3, "Packaging" | SAPI README |
| E-22 | Per-endpoint tools removed 2025-12-18; `mcp.tags`, `tool_name`, `description` feed nothing | research "History of the tool design" (MTRM, Modern Treasury commit `f01e05f6`) | — |

### A.3 UNCONFIRMED (U-rows)

| U | Item | Fallback in M8 | Who settles it |
|---|---|---|---|
| U-1 | The docs-search record at a Stainless-vintage pin (E-9 is MUXH only) | adopt E-9 as observed; a format version field is not added | M9, if a Stainless-vintage local-search pin is found (MT is the candidate) |
| U-2 | Whether SDKJSON calls the TypeScript language `typescript` or `node` (both are in its language list) | `typescript`, as MUXH's `perLanguage` does | M20 |
| U-3 | Whether `mcp: false` removes a method from the generated `methods.ts` and the docs search | removes it (the plain meaning of the key); stays in SDKJSON | M9 |
| U-4 | PowerShell snippets (`http.powershell`) | not written by M8 | M20 1571 (`HttpSnippetService.renderPowerShell`) |
| U-5 | How `x-stainless-examples` maps to `custom:<name>` (title, or a generated name) | `custom:<title>`, else `custom:Example <n>` in spec order | M20 |
| U-6 | What `diagnostics` holds in SDKJSON | `{}` | M20 |
| U-7 | The `security` entry shape on a method | `{ scheme, scopes }` from the method's security alternatives | M20 |
| U-8 | Whether the method `cli.format` enum accepts `jsonl` | **Resolved (challenge round):** 705 reuses `outputFormats`, which holds `jsonl` (`target-schema-fragments.constant.ts:10`) | M8 705 |
| U-9 | `configRef` and `oasRef` string formats | `configRef`: the config key path (`resources.a.subresources.b.methods.m`); `oasRef`: the method's `specPointer` | M20 |
| U-10 | Whether `@modelcontextprotocol/client` 2.6.0 negotiates down to a v1 `1.32.x` server (protocol 2025-11-25) | the shared client on v2; if it fails, the client file falls back to v1 1.32.3 | M8 727 |

---

## B. SDKJSON field map

Each field: where stainlex takes it from, and the consumer that proves the name.

| Field | Source in the SDK model | Consumer evidence |
|---|---|---|
| `name` | `model.client.className`'s project name (`organizationName` when set) | DP loaders take a project name |
| `kind` | `'spec'` | research field list |
| `security_schemes` | `client` security schemes, one per written scheme | E-18 |
| `resources` | `model.resources` in model order, recursively; `$shared` for shared models | E-18 (`spec.resources['$shared']`) |
| `resources.*.methods.*` | each written method; `endpoint` = `path`, `httpMethod`, `summary`, `description`, `deprecated` from `deprecation` | E-16, E-9 |
| `resources.*.models.*` | each declared model of the resource; `isImplicit` true for an inline model | research node list |
| `metadata[language]` | `targetPackages` entry: `package_title` = package name, `version` from the release manifest when present else `0.0.1` (chamelaion comments the same default), `install` from the profile's install line, `repo_url` from the resolved repository | research "migration seam" |
| `readme[language]` | the README text the target writes (built once, passed in) | research field list |
| `decls[language]` | `ISdkJsonDeclarationWriter` when the profile has one, else `{}` | E-18 |
| `snippets['<language>.default'][path]` | `CodeSnippetService` per configured target | E-17 |
| `snippets['http.curl'][path]` | `HttpSnippetService` | E-17 |
| `snippetResponses.http[path].default` | the method's success response examples (`IMethodExampleModel.response` and spec examples) | E-19 |
| `snippetResponses.http[path]['custom:<name>']` | each `x-stainless-examples` entry's `response` | E-17, U-5 |
| `diagnostics` | `{}` | U-6 |
| `docs.languages` | the configured snippet languages plus `http` | DP `packages/docs-ui/src/routing.ts:197,221@5ae2b1f` (routes from `spec.docs?.languages ?? ['http']`) |

**Erratum 2026-12-25 (M8 task 718, lane E review M-7).** As built, three rows differ from this table, each on pin
evidence: `endpoint` is `<httpMethod> <path>` (`post /accounts`), not the bare path, as docs-ui and docs-search take
the path from after the method (DP `packages/docs-ui/src/components/overview.tsx:73`, `markdown/index.ts:50`,
`packages/docs-search/src/indexer.ts:74@5ae2b1f`); methods and models carry `title` (DP `routing.ts:211-214`,
`indexer.ts:73,138,159`); and every resource carries `subresources`, `{}` when empty, because docs-ui's
`isResourceEmpty` reads it unguarded (DP `packages/docs-ui/src/utils.ts:34-39`). The docs-search record (719) keeps
E-9's bare-path `endpoint`. Do not change the code back to this table.

---

## C. The renumber's file list (task 700, D168)

| File or set | Change |
|---|---|
| `wiki/02-spec/f43-studio.md`, `f44-language-server.md` | `phase: 3` → `4` |
| `f24`–`f28`, `f32-openapi-target.md` | `4` → `5` |
| `f36-code-samples.md` | `4` → `3` |
| `f29-terraform.md`, `f33-sql-target.md` | `5` → `6` |
| `f30-cli-target.md`, `f31-mcp-server.md`, `f45-docs-site.md` | `5` → `3`; F31's `depends_on` keeps F45 (D172 makes SDKJSON phase 3) |
| `wiki/02-spec/index.md` | title and `count:` 49; each row's Phase column in the same commit as its page (else PHASE MISMATCH); the D129 note gets a dated D168 note |
| `wiki/04-migration/key-mapping-{config,extensions,resources,targets}.md` | the Phase column of every row owned by a moved feature |
| F-pages whose `open_in_later_phase` owners say `phase 3` for work that is not phase 3 (F7, F8, F11, F13, F14, F15, F19, F20, F21, F22, F23, F23-notes, F34, F37, F38, F40, F46; the task greps for the full list) | `phase 3` → `phase 4`, except D115's F21 Deno reconnect row, which stays `phase 3`; one dated note per page |
| `packages/config/src/constants/key-ownership.constant.ts` | regenerated by `node tools/generate-key-ownership.mjs`, never hand-edited |
| `apps/cli/src/constants/later-phase-commands.constant.ts` and `cli-program.service.spec.ts` | studio and lsp `phase: 3` → `4`; the later-phase test expects `phase 4 (F43)` |
| `goPhase3Owner` (`go-written-scope.constant.ts`), `pythonPhase3Owner` (`python-target.constant.ts`) | owner text `'phase 3, re-check on new evidence'` → `phase 4`; the specs asserting it; renaming the constants is a names-page item |
| `packages/config/src/services/unhonoured-key-report.service.spec.ts` | the kotlin case names `phase 5` (unchanged number, re-checked) |
| `tools/verify-wiki.py` | the gap check covers F1–F49 (`range(1, 50)`) |
| `CLAUDE.md`, `wiki/README.md`, `tools/generate-exports.py`, the agent brain | "48 features" → 49 |
| `wiki/05-roadmap/build-order.md`, `pending-work.md`, `pending-work-phase-2.md` | the new order and carry-over rows by dated note, never a rewrite |
| `agent-brain/memories/project/project-phase-status.md` | updated; `node agent-brain/bin/brain-index.mjs` rerun |

The D129 carry-over table (decision log — phase 3) applies unchanged: every item it moves to phase 4 still goes to
phase 4, and D115's Deno reconnect row stays phase 3.
