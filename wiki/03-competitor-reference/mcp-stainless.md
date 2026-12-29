---
title: MCP server generation — Stainless (competitor research)
sources:
  - https://www.stainless.com/docs/mcp/
  - https://www.anthropic.com/news/anthropic-acquires-stainless
  - http://web.archive.org/web/20260519052702/https://www.stainless.com/docs/mcp/
  - https://api.stainless.com/api/ai/instructions/mux
  - https://github.com/stainless-api/stainless-api-typescript/tree/f376717582db924699ab47310c3ef1e764a275f4/packages/mcp-server
  - https://github.com/muxinc/mux-ts/tree/v14.0.0/packages/mcp-server
  - https://github.com/muxinc/mux-ts/tree/39adf9c0e710689ffc1000d04b805974c694ee17/packages/mcp-server
  - https://github.com/runloopai/api-client-ts/tree/0920ed35d26d432bf31273c83a5dc2fb87b43ab5/packages/mcp-server
  - https://github.com/coingecko/coingecko-typescript/tree/463588d1be32e0efe2c356b3d522a9ed7dd70445/packages/mcp-server
  - https://github.com/Modern-Treasury/modern-treasury-node/tree/0e5e99781a16333904859decdad224d6630e8704/packages/mcp-server
  - https://github.com/Modern-Treasury/modern-treasury-node/commit/f01e05f6
  - https://github.com/muxinc/mux-ts/commit/bcf4b965
retrieved: 2026-12-24
---

# MCP server generation — Stainless

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page is competitor research for phase 3 ([P11 and P12](../01-principles/principles.md)):
how Stainless generates a Model Context Protocol (MCP) server, what a user must learn before the first
working server, and what leaving it takes.

The config keys, documented flags and Docker secrets are already recorded in
[MCP server (Stainless reference)](../03-stainless-reference/targets/mcp.md), retrieved 2026-10-28. **This page
adds only what is new or changed**, mostly from the generated code itself. The owning stainlex feature is
[F31](../02-spec/f31-mcp-server.md).

**Sources** (all retrieved 2026-12-24):

| Key | URL |
|---|---|
| [DOCS] | https://www.stainless.com/docs/mcp/ (now a 301 redirect, see below) |
| [ACQ] | https://www.anthropic.com/news/anthropic-acquires-stainless |
| [WB] | http://web.archive.org/web/20260519052702/https://www.stainless.com/docs/mcp/ (Wayback capture of 2026-05-19) |
| [SAPI] | `stainless-api/stainless-api-typescript` at `f376717582db924699ab47310c3ef1e764a275f4`, `packages/mcp-server/` |
| [MUX14] | `muxinc/mux-ts` at tag `v14.0.0` (`4fdc0154fa`), `packages/mcp-server/` |
| [MUXH] | `muxinc/mux-ts` at `39adf9c0e710689ffc1000d04b805974c694ee17`, `packages/mcp-server/` |
| [RUN] | `runloopai/api-client-ts` at `0920ed35d26d432bf31273c83a5dc2fb87b43ab5`, `packages/mcp-server/` |
| [CG] | `coingecko/coingecko-typescript` at `463588d1be32e0efe2c356b3d522a9ed7dd70445`, `packages/mcp-server/` |
| [MT] | `Modern-Treasury/modern-treasury-node` at `0e5e99781a16333904859decdad224d6630e8704`, `packages/mcp-server/` |
| [MTRM] | https://github.com/Modern-Treasury/modern-treasury-node/commit/f01e05f6 (removal of the old tool schemes) |
| [MUX25] | https://github.com/muxinc/mux-ts/commit/bcf4b965 (2025-08-21 generation, `src/options.ts`) |

GitHub file paths below are relative to `packages/mcp-server/` in the named repo.

---

## What changed since the reference page

1. **The docs are gone.** Every `www.stainless.com` URL, the docs and pricing included, now returns HTTP 301
   to the Anthropic announcement of its Stainless acquisition, dated 2026-05-18 [DOCS][ACQ]. The announcement
   says nothing about the future of MCP generation or hosted services [ACQ]. The last readable copy of the MCP
   overview is the 2026-05-19 Wayback capture [WB].
2. **The hosted back-end is down.** On 2026-12-24, `api.stainless.com` returned HTTP 522 for the instructions,
   docs-search and code-tool endpoints. `*.stlmcp.com` and the VS Code deeplink redirector
   `vscode.stainless.com` did not answer at all (probed with `curl`).
3. **The generated defaults pointed at that back-end.** At [SAPI] (2026-03-02) and [MUX14] (2026-04-16), the
   default `--code-execution-mode` is `stainless-sandbox`. At [MUX14] the default `--docs-search-mode` is
   `stainless-api` (`src/options.ts`). A server generated in that window and started with no flags now fails
   its code tool and its docs tool. It recovers only if the user passes `--code-execution-mode=local`, and on
   builds that have the flag, `--docs-search-mode=local`. **This is the largest switching cost a Stainless MCP
   user faces today.**
4. **Docs search became local.** A local search mode arrived on 2026-03-27 ("support local docs search in MCP
   servers", in [MT]'s history). It uses `src/local-docs-search.ts`, an embedded index of about 1.18 MB in
   [MUX14], plus an optional `--docs-dir` of extra Markdown or JSON files.
5. **Builds made without the Stainless API are local-only.** In [MT], `--code-execution-mode` accepts only
   `local`. The flag's help says the server was generated without access to the Stainless API (`src/options.ts`).
6. **The per-endpoint design was removed on 2025-12-18** [MTRM]. This settles an open item on the reference
   page. See [History](#history-of-the-tool-design).
7. **Customers now run their own pipelines.** The last `stainless-app[bot]` commits to these MCP servers date
   from March and April 2026. Later commits come from customer bots:
   - Mux: "move to a new SDK generation pipeline", 2026-08-10;
   - CoinGecko: `stlc-bot`;
   - Modern Treasury: `mtengbot`;
   - Telnyx: "restore MCP server source files from v6.83.0".

   Mux's pipeline has since added a `remote` execution mode and other features ([MUXH], below).

## What it generates

A Node package at `packages/mcp-server` inside the TypeScript SDK repo, published to npm with the SDK's
version [WB]. Files common to [SAPI], [MUX14], [RUN] and [CG]:

| Path | What it is |
|---|---|
| `src/index.ts`, `src/stdio.ts`, `src/http.ts` | Entry point and the two transports |
| `src/server.ts` | Builds an `McpServer` from `@modelcontextprotocol/sdk` and registers the selected tools |
| `src/options.ts` | CLI flags (yargs) and query-string options (zod) |
| `src/code-tool.ts`, `src/code-tool-worker.ts`, `src/code-tool-types.ts`, `src/code-tool-paths.cts` | The `execute` tool and its Deno worker |
| `src/docs-search-tool.ts`, `src/local-docs-search.ts` | The `search_docs` tool, remote or local |
| `src/methods.ts` | Registry of every SDK method: call name, dotted name, HTTP method and path |
| `src/instructions.ts` | Server instructions, fetched or read from a file |
| `src/auth.ts` | Maps HTTP request headers to SDK client options |
| `manifest.json` | MCPB (formerly DXT) manifest |
| `Dockerfile` | Container image |
| `cloudflare-worker/` | Only when `generate_cloudflare_worker` is set (present in [MUX14]) |
| `tests/options.test.ts`, `jest.config.ts`, `tsconfig*.json`, `tsc-multi.json`, `scripts/*.cjs`, `build` | Build and test scaffolding |

## Tool design (code mode)

The server registers two tools, both on by default (`selectTools` in `src/server.ts`, [MUX14]):

- **`execute`.** It takes `code`, a required string, and `intent`, an optional string.
  - The tool description tells the model to define `async function run(client)`. The tool returns what that
    function returns, plus anything it logs.
  - The description also says that variables do not persist between calls and that the code cannot reach the
    network outside the SDK client.
  - In `stainless-sandbox` mode, the code, the project name and the `intent` text went to
    `api.stainless.com/api/ai/code-tool`. The tool schema says `intent` is used "for improving the service"
    (`src/code-tool.ts`, [MUX14]).
- **`search_docs`.** It takes `query` and `language`, both required, and an optional `detail`
  (`default` or `verbose`). It is marked `readOnlyHint` and covers nine languages, from `http` and `python`
  to `terraform` and `kotlin` (`src/docs-search-tool.ts`, [MUX14]).

**Local execution** [MUX14]:
- The worker runs under Deno through `@valtown/deno-http-worker`.
- It looks for `deno` on `PATH` first, then for the npm `deno` package.
- Permissions: reads limited to the package directory, network limited to the SDK base URL's host, and
  environment access allowed.

**Method blocking** [MUX14]:
- Blocking is a substring check: the code is refused if it contains a blocked method's dotted name.
- The source says plainly that this does not stop obfuscated code, and that real limits belong in scoped API
  keys.

**Server instructions** (`src/instructions.ts`, [MUX14]):
- The server fetches instructions from `api.stainless.com/api/ai/instructions/<project>`. The URL can be
  overridden with `CODE_MODE_INSTRUCTIONS_URL`.
- Results are cached for 15 minutes.
- If the fetch fails, the server falls back to built-in text. That text names both tools, describes the
  workflow, and states a 30-second limit per HTTP request and about 5 minutes per code run.
- `--custom-instructions-path` replaces the fetched text.

## Runtime flags of the generated server

These are the flags in the generated code at [MUX14]. The reference page lists only the flags the docs named.

| Flag | Default | Note |
|---|---|---|
| `--tools` / `--no-tools` | both tools | Each takes `code` or `docs`. |
| `--code-execution-mode` | `stainless-sandbox` at [SAPI]/[MUX14]; `local` at [MT]/[MUXH] | `[MUXH]` adds `remote`. |
| `--code-allow-http-gets`, `--code-allowed-methods`, `--code-blocked-methods` | everything allowed | Regex lists matched against dotted method names. |
| `--docs-search-mode` | `stainless-api` at [MUX14]; `local` at [MUXH] | Not present at [SAPI]. |
| `--docs-dir` | none | Extra files for local search. |
| `--custom-instructions-path` | none | Replaces the instructions. |
| `--stainless-api-key` | `STAINLESS_API_KEY` | Only for the hosted endpoints. |
| `--transport` | `stdio` | Or `http`, which serves Streamable HTTP. |
| `--port`, `--socket` | `3000`, none | HTTP only. |
| `--log-format`, `--debug` | `json`, or `pretty` on a TTY | Logging uses pino. |

- Every flag can also be set as an environment variable with the `MCP_SERVER_` prefix (yargs `.env('MCP_SERVER')`).
- Over HTTP, the query string can set `tools`, `no_tools` and `tool` (`parseQueryOptions`).

## Auth

From `src/auth.ts` and `src/http.ts` in [MUX14] and [SAPI]:
- **stdio.** Credentials come from the SDK's usual environment variables, for example `MUX_TOKEN_ID`.
- **HTTP.** `Authorization: Basic` or `Bearer` is mapped onto the SDK's security schemes. One extra header per
  credential is also accepted, for example `x-mux-token-id`. The README lists these headers in a table.
- **OAuth.**
  - A missing credential gets a 401 with `WWW-Authenticate: Bearer resource_metadata=...`.
  - `/.well-known/oauth-protected-resource` serves the configured `authorization_servers`.
  - There is also a `/health` route.
- **Header overrides.** Callers may send `x-stainless-mcp-client-envs` (environment values, such as
  credentials) and `x-stainless-mcp-client-permissions` (code-tool permission changes). [MUXH] adds
  `--no-client-header-overrides` so a public deployment can refuse both.
- **Cloudflare Worker.** The `cloudflare-worker/` app wraps the server in the Cloudflare Agents `McpAgent`
  and `@cloudflare/workers-oauth-provider`. It serves `/mcp` (Streamable HTTP), `/sse` (legacy SSE) and an
  `/authorize` consent page (`cloudflare-worker/src/index.ts`, [MUX14]).

## Packaging and distribution

**npm.** `npx -y <pkg>-mcp`. The README carries:
- client snippets for `mcpServers` JSON;
- a Cursor deeplink button;
- a VS Code link, which goes through the `vscode.stainless.com` redirector at [SAPI];
- a `claude mcp add` command [SAPI][MUX14].

**MCPB.** `manifest.json` has `dxt_version: 0.2` and `server.type: node`.
- It maps every SDK environment variable to `user_config` and requires Node 18 or newer.
- It sets `tools_generated: true` ([MUX14] `manifest.json`).
- The bundle is attached to each GitHub release [WB].

**Docker.** A two-stage build: a `node:24-alpine` builder, then a `denoland/deno` Alpine runtime that runs
as a non-root user, with `ENTRYPOINT ["node", "index.js"]` ([MUX14] `Dockerfile`).

**Registries.** [CG] adds a `glama.json` for the Glama directory. That is a customer addition (UNCONFIRMED
whether Stainless generated it).

## Least-brain-work teardown

What a user had to do before the first working server, as of [WB] and [MUX14]:

1. Have a Stainless project with a TypeScript target. The MCP server cannot exist without one [WB].
2. Add `options.mcp_server` to `stainless.yml`, by hand or through Studio's "Add SDKs" button [WB].
3. Set up an npm production repo and cut a release. The package publishes together with the SDK [WB].
4. Each end user then edits a client config with `npx -y <pkg>-mcp` and one environment variable per SDK
   credential. Mux has six [MUX14 README].
5. Concepts the end user meets:
   - "code mode";
   - the two tools;
   - the Deno requirement for local execution;
   - after the shutdown, the flags that switch off the hosted defaults.

**Strengths.**
- One config key turns the whole thing on.
- Two tools keep the client's context small.
- One build produces npm, MCPB, Docker and a Worker.

**Brain-work costs.**
- The server is tied to the TypeScript SDK.
- Defaults depended on a hosted service.
- Deno is required for local execution.
- Several credentials need several environment variables.
- The permission flags are regexes over SDK method names.

## History of the tool design

1. **2025, one tool per endpoint.** At [MUX25] (2025-08-21) the Mux server had 125 tool files under
   `src/tools/`. Its flags included:
   - `--tools` = `dynamic`, `all` or `code`;
   - filters `--resource`, `--operation`, `--tag` and `--tool`, each with a `--no-` form;
   - a `--client` preset, such as `claude`, `cursor` or `openai-agents`;
   - `--capability` switches for client limits.
2. **2025-12-18, code mode only.** The breaking commit removed:
   - the "all tools" and "dynamic tools" schemes;
   - resource and tag filtering;
   - jq filtering;
   - client compatibility controls.

   Its stated migration is to drop every flag except `--port`, `--transport`, `--socket` and `--tools=docs`
   [MTRM].
3. **Consequence for the config.** The `resources.*.mcp` and `methods.*.mcp` keys (`tags`, `tool_name`,
   `description`) feed features that the generated server no longer has [MTRM]. Whether the generator still
   reads them for anything else is UNCONFIRMED.

## Hosting, lock-in, licence and pricing

- **Hosting.** Stainless-hosted servers (`*.stlmcp.com`) and the Stainless sandbox were deprecated and are now
  unreachable. Self-hosting means the Docker image or the Worker ([reference page](../03-stainless-reference/targets/mcp.md)).
- **Lock-in.**
  - The generated source sits in the customer's repo, which keeps every CI path alive.
  - The live dependencies were the instructions, docs-search and sandbox endpoints on `api.stainless.com`.
  - The generator itself needed a Stainless account.
- **Licence.** The generated code is under the SDK repo's own licence. The generator was proprietary
  (per-repo licence UNCONFIRMED).
- **Pricing.** An MCP server counted as one generator under Stainless pricing. Hosted remote MCP was a paid
  extra ([pricing and tiers](../03-stainless-reference/pricing-and-tiers.md)). No current price exists.

## Limits

- TypeScript-only, and dependent on the TypeScript target.
- Local code execution needs Deno. [MUXH]'s own README says Deno 2.9 or newer.
- About 30 seconds per HTTP request and about 5 minutes per code run (fallback instructions, [MUX14]).
- Method blocking is not a security boundary (`src/code-tool.ts`).
- There are no per-endpoint tools at all. A client that wants plain tools, or that already runs code mode,
  has no fallback. Compare Cloudflare's `?codemode=false` in [others](mcp-others.md).

## What migrating away needs

1. **Keep the generated package.** It already lives in the customer's repo and runs offline once started with
   `--code-execution-mode=local` and `--docs-search-mode=local`.
2. **Regenerate.** Point a new generator at the same `stainless.yml` and OpenAPI spec. To be compatible, it
   must reproduce the tool names (`execute`, `search_docs`), the package name, the flag names, the
   `MCP_SERVER_*` environment variables, the auth headers and the MCPB `user_config` keys, so that end-user
   client configs keep working.
3. **Replace the hosted pieces.**
   - Instructions: built-in text or a file.
   - Docs search: the embedded index.
   - Sandbox: local Deno, or a self-run sandbox (Mux's `remote` mode and `mcp-code-runner` bin are one example).
   - VS Code deeplinks: a direct `vscode:` URL instead of `vscode.stainless.com`.
4. **End users** who pinned `*.stlmcp.com` URLs must move to a self-hosted URL. Nothing can redirect that
   domain.

## Candidate repos (pinned under `test/reference/`)

| Repo at commit | Path | Generated by | Use |
|---|---|---|---|
| `stainless-api/stainless-api-typescript` @ `f376717582db924699ab47310c3ef1e764a275f4` (release 0.5.0, 2026-03-02) | `packages/mcp-server` | Stainless Bot | Cleanest Stainless output, with Docker workflow; no Worker |
| `muxinc/mux-ts` @ `39adf9c0e710689ffc1000d04b805974c694ee17` (2026-12-21) | `packages/mcp-server` (incl. `cloudflare-worker/`) | Mux's own pipeline, Stainless-derived | Worker present; `remote` mode and header overrides are Mux additions. For pure Stainless output use tag `v14.0.0` |
| `runloopai/api-client-ts` @ `0920ed35d26d432bf31273c83a5dc2fb87b43ab5` (2026-11-05) | `packages/mcp-server` | `options.ts` last touched by `stainless-app[bot]` on 2026-03-18; later commits by Runloop | Stainless code-mode server, March 2026 vintage |
| `coingecko/coingecko-typescript` @ `463588d1be32e0efe2c356b3d522a9ed7dd70445` (2026-12-23) | `packages/mcp-server` (adds `glama.json`, `remote-sandbox-handler.ts`) | `stlc-bot` after 2026-07 | Shows customer drift after Stainless |

Other public repos with a generated `packages/mcp-server`, found by GitHub code search for `X-Stainless-MCP`
(not pinned):
- `Modern-Treasury/modern-treasury-node`
- `team-telnyx/telnyx-node`
- `writer/writer-node`
- `beeper/desktop-api-js`
- `Finch-API/finch-api-node`
- `RetellAI/retell-typescript-sdk`
- `run-llama/llama-parse-ts`
- `dodopayments/dodopayments-typescript`
- `conductor-is/quickbooks-desktop-node`
