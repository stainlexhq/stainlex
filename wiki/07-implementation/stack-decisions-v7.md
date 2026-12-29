---
title: Stack decisions v7
version: 7
status: S21–S24 added 2026-12-24 (M8 v2, D175), ruled overnight by delegation; awaiting the maintainer's review
---

# Stack decisions v7

These are the technology choices for **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration. Version 7 pins what phase 3's generated outputs and `stainlex mcp`
load: the MCP SDK, the Deno worker library and the docs-search libraries of the generated MCP server (F31), and the Go
libraries of the generated CLI (F30). It is decision [D175](../06-decisions/decision-log-phase-3-m8-v1.md) of the
[M8 common design](phase-3/m8-common-design-v2.md). Version 6 belongs to the monitor and is unchanged.

**Changes from [v6](stack-decisions-v6.md):**
- S1–S20 are unchanged and carried by reference from v2–v6. Nothing is copied here, so nothing can drift.
- S17 (Deno 2.9.8) is **reused** by phase 3 for checking the generated MCP server (D176); no second Deno pin exists.
- S21–S24 are new. The docs site's Astro and Starlight pins are M20's, in a later version of this page.
- The rest of the generated MCP server's runtime list (`express`, `pino`, `yargs`, `zod`, `qs`, `typescript` 5.8.3,
  `@anthropic-ai/mcpb`) is seeded at the versions RUN's `yarn.lock` resolves; the Cloudflare Worker's packages and
  the Docker base image (`denoland/deno:alpine-2.7.1`, SAPI `Dockerfile:46`) and the `deno` optional dependency are
  M9's to pin (its design E-41), by dated note here.

| # | Layer | Choice |
|---|---|---|
| S1–S20 | As in v2–v6 | Unchanged |
| S21 | MCP SDK | **`@modelcontextprotocol/sdk` 1.32.3** (MIT, patched 2026-12-17). The generated server declares `^1.32.3`; stainlex's seed and `apps/cli` (`stainlex mcp`, F47) use 1.32.3 exactly. One pin in the repository. |
| S22 | Deno worker (generated code tool) | **`@valtown/deno-http-worker` 0.0.21** (MIT), with Deno found on `PATH`, else the npm `deno` package. |
| S23 | Docs search (generated docs tool) | **`fuse.js` 7.1.0** (Apache-2.0) as every pin has it; **`minisearch` 7.2.0** (MIT) for the local docs search. |
| S24 | Go CLI libraries (generated CLI) | **`github.com/urfave/cli/v3` v3.6.2, `github.com/urfave/cli-docs/v3` v3.1.0, `github.com/charmbracelet/bubbletea` v1.3.10, `github.com/tidwall/gjson` v1.18.0**, Go 1.25. |

**The version rule.** Generated output follows Stainless, so each pin is the newest version a **Stainless-vintage**
reference resolves (a pin whose files the Stainless bot last wrote), checked against the seven-day
`minimumReleaseAge`, and **raised to the newest patched release of the same major line** when a security fix exists
after it (S21 only, today). Customer pipelines after Stainless's shutdown (Mux since 2026-08-10, CoinGecko's `stlc-bot`) show
newer versions; they are recorded as drift, not followed.

---

## Why S21: `@modelcontextprotocol/sdk` 1.32.3

- **Evidence.** SAPI (Stainless's own SDK, 2026-03-02) declares `^1.26.0` (`stainless-api-typescript-f3767175`,
  `packages/mcp-server/package.json:34@f376717`). RUN (Stainless bot, 2026-03-18) declares `^1.27.1` and its
  `yarn.lock` resolves **1.27.1** (`runloop-api-client-ts-0920ed35`, `packages/mcp-server/yarn.lock:791-793@0920ed3`).
  CoinGecko declares `^1.30.0` and Mux `^1.32.0`; both are post-Stainless pipelines.
- **Why 1.32.3, not 1.27.1.** Both Stainless caret ranges admit 1.32.3, so the generated code's API line is the one
  Stainless wrote against; 1.32.3 carries the security fixes released after 1.27.1 (M11 design D216 records the
  2026-12-17 patch). A fresh end-user install would resolve a 1.32.x under Stainless's own range anyway. Task 702
  confirms the release is at least seven days old and its provenance under `trustPolicy: no-downgrade`.
- **One pin for both consumers.** `stainlex mcp` (M11) is stainlex's own server, with no parity constraint, but two
  MCP SDK versions in one repository is two upgrade paths and two seeds. The phase 2 seeding of 1.24.2 for the
  anthropic baseline tests (decision log — phase 2) is a test import of a pinned customer SDK and stays as it is.
- **Not SDK v2.** The newer `@modelcontextprotocol/server` (v2, MCP spec 2026-07-28) is adopted by other generators
  ([mcp-others](../03-competitor-reference/mcp-others.md)). Moving the generated server to it breaks parity with the
  generated code already in ex-Stainless customers' repositories; the move, when it comes, converts M9's templates and
  M11 together, once.
- **Cost if wrong.** Medium: a v2 move touches M9 and M11.

## Why S22: `@valtown/deno-http-worker` 0.0.21

- **Evidence.** SAPI `package.json:35@f376717` (`^0.0.21`); RUN resolves 0.0.21 (`yarn.lock:1200-1202@0920ed3`); CG
  `^0.0.21`. Mux moved to `^3.0.0` in its own pipeline. The code tool imports `newDenoHTTPWorker` and looks for `deno`
  on `PATH` first, then in `node_modules` (SAPI `src/code-tool.ts:6,190-204`).
- **Deno.** The generated server needs Deno at its user's site; Mux's later pipeline declares `deno` `^2.9.0` as an
  optional dependency (`mux-ts-39adf9c0`, `package.json:85-87@39adf9c`). Stainlex's own checks use S17 (2.9.8), which
  meets that floor. SAPI's Docker runtime stage uses a `denoland/deno` 2.7.1 Alpine image (`Dockerfile:46`); the
  Docker base image is M9's to pin.
- **Cost if wrong.** Medium: the worker glue changes with the library's major version.

## Why S23: `fuse.js` 7.1.0 and `minisearch` 7.2.0

- **Evidence.** `fuse.js` `^7.1.0` in all four MCP pins (SAPI `package.json:39`; RUN resolves 7.1.0,
  `yarn.lock:2253-2255`). `minisearch` `^7.2.0` in Mux and CoinGecko (`package.json:47@39adf9c`, `:44@463588d`), which
  load the embedded docs-search entries into MiniSearch (`src/local-docs-search.ts:3`). Local docs search arrived in
  Stainless output on 2026-03-27 (research, "What changed" 4), after SAPI and RUN were cut, so no Stainless-vintage pin
  shows `minisearch` (U-1 of the M8 design appendix 2).
- **Cost if wrong.** Low: a search library swap is inside one generated file.

## Why S24: the Go CLI libraries

- **Evidence.** `stainless-api-cli` (Stainless's own CLI, `7840ca6`) pins urfave/cli v3.6.2, cli-docs v3.1.0,
  bubbletea v1.3.10 and gjson v1.18.0 on Go 1.25 (`go.mod:3,7,20,23-24`). Three independent organisations (courier,
  llama-parse, mercury) agree on an older set: v3.3.2, v3.0.0-alpha6, v1.3.6, v1.18.0. The newest Stainless-generated
  set is chosen; `stainless-api-cli` mixes hand-written commands, so M10 confirms `go.mod` is generator-managed there
  and amends this row by dated note if not.
- **Note (2026-12-25, ruling R55):** bubbletea is no longer used by the generated CLI. See the note under D202.
- **Cost if wrong.** Low: a `go.mod` line and its `go.sum` seed.

## Seeding

S21–S23 and the rest of the generated MCP server's runtime list are seeded into pnpm's store by
`tools/seeds/mcp-server-packages.txt` (M8 task 702); S24 into the Go module cache by `tools/seeds/go-modules.txt` (task
703). Both print a cache key and fail offline naming their seed command, like the existing seeds.
