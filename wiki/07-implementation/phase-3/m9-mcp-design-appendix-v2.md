---
title: M9 design (v2), appendix — evidence rows and U-rows for the generated MCP server
version: 2
status: draft 2026-12-24
milestone: M9
---

# M9 design (v2), appendix — evidence

The evidence behind the [M9 design v2](m9-mcp-design-v2.md) and [part 2](m9-mcp-design-2-v2.md). Every shape cites
a pin as file:line, read on 2026-12-24 from `test/reference/.cache/<pin>-source/` after `pnpm reference:fetch <pin>`.
Paths are under `packages/mcp-server/` unless they start with `/`. Castiron output is not used.

| Key | Pin | Provenance |
|---|---|---|
| [SAPI] | `stainless-api-typescript-f3767175` | Stainless Bot, 2026-03-02 |
| [RUN] | `runloop-api-client-ts-0920ed35` | `src/options.ts` last touched by `stainless-app[bot]`, 2026-03-18 |
| [CG] | `coingecko-typescript-463588d1` | latest Stainless generation (local-only); `glama.json` and `remote-sandbox-handler.ts` are customer additions, not used |
| [MUXH] | `mux-ts-39adf9c0` | Mux's pipeline after 2026-08, Stainless-derived; a shape seen only here is marked as such |
| [MUX25] | `muxinc/mux-ts` at `bcf4b965` | The 2025-08-21 Stainless generation, read online, not pinned (U-13) |

## Evidence rows

| Row | Shape | Citation |
|---|---|---|
| E-1 | `main`: parse options, select tools, log the tool names to stderr, switch on transport; HTTP listens on `socket ?? port` | [SAPI] `src/index.ts:9-31` |
| E-2 | Streamable HTTP: a new `McpServer` per POST at `/`; GET and DELETE answer 405 with JSON-RPC `-32000`; `/health` answers `OK` | [SAPI] `src/http.ts:42-51`, `:53-71`, `:97-102`; [CG] `src/http.ts:197-202` |
| E-3 | No tools left: "No tools match the provided filters." and exit 1 | [SAPI] `src/index.ts:52-55` |
| E-4 | stdio transport | [SAPI] `src/stdio.ts:1-13`; [CG] `src/stdio.ts` |
| E-5 | Flags: `--code-allow-http-gets`, `--code-allowed-methods`, `--code-blocked-methods`, `--code-execution-mode` (`local` only, default `local`), `--custom-instructions-path`, `--debug`, `--docs-dir`, `--docs-search-mode` (`local`), `--log-format`, `--no-tools`, `--port` (3000), `--socket`, `--tools` (`code`, `docs`), `--transport` (`stdio`, `http`); `.env('MCP_SERVER')`; no `.strict()` | [CG] `src/options.ts:36-115`; [SAPI] `src/options.ts:28-87` |
| E-5b | Query options over HTTP: `tools`, `no_tools`, `tool` | [SAPI] `src/options.ts:116-150` |
| E-5c | Older default `--code-execution-mode=stainless-sandbox` | [SAPI] `src/options.ts:47-53`; [RUN] `src/options.ts:48-51` |
| E-6 | `--client-header-overrides`, default true | [MUXH] `src/options.ts:37-42` (Mux pipeline only) |
| E-7 | Server name `<snake case of the SDK package>_api`, version = package version | [SAPI] `src/server.ts:20-30` (`stainless_api_sdk_api` for `@stainless-api/sdk`); [CG] `src/server.ts:31-32` |
| E-8 | Lazy client from the SDK's env options, plus `X-Stainless-MCP: true` default header; init failure is an `isError` tool result | [SAPI] `src/server.ts:63-88`, `:106-119` |
| E-9 | `logging/setLevel` maps MCP levels to the SDK's log level | [SAPI] `src/server.ts:131-157` |
| E-10 | `execute`: `code` (required string), `intent` (optional string); the prompt asks for `async function run(client)` | [SAPI] `src/code-tool.ts:24-44`, `:67-84` |
| E-10b | `execute` annotated `readOnlyHint: true` unconditionally | [CG] `src/code-tool.ts:77-79` |
| E-11 | Blocked-method pre-check: refuse if the code contains a blocked method's dotted name | [SAPI] `src/code-tool.ts:99-108`; [CG] `src/code-tool.ts:97-106` |
| E-12 | Permission resolution: allowed = GETs if `allow_http_gets` plus unanchored `RegExp.test` matches, minus blocked; neither set means all | [SAPI] `src/methods.ts:150-206`, `:208-218` |
| E-13 | "Not secure against obfuscation" | [SAPI] `src/code-tool.ts:94-98` |
| E-14 | `search_docs`: `query`, `language` (9-value enum) required, `detail` (`default`, `verbose`); `readOnlyHint` | [SAPI] `src/docs-search-tool.ts:13-39`; [CG] `src/docs-search-tool.ts:15-42` |
| E-15 | Embedded method records with `perLanguage` examples, and embedded READMEs per language | [CG] `src/local-docs-search.ts:13-25`, `:52`, `:3823` |
| E-16 | MiniSearch fields, `prefix`, `fuzzy: 0.1`, boosts | [CG] `src/local-docs-search.ts:3836-3861` |
| E-17 | Search: language filter on prose, merge by score, `maxLength` 100 000, truncation line; the tool asks for 10 results | [CG] `src/local-docs-search.ts:3889-3968`; `src/docs-search-tool.ts:63` |
| E-17b | `--docs-dir` loaded at start | [CG] `src/local-docs-search.ts:3877-3887`; `src/server.ts:71-73` |
| E-18 | Worker input and output types | [SAPI] `src/code-tool-types.ts:5-17`; `src/code-tool-paths.cts:3`; [CG] `src/code-tool-paths.cts:3-5` |
| E-19 | Deno lookup: `command -v deno`, then `node_modules/deno/bin.cjs`; the not-found message | [SAPI] `src/code-tool.ts:190-212` |
| E-20 | `newDenoHTTPWorker` flags: `--node-modules-dir=manual`, `--allow-read=<worker, node_modules, package, real SDK dir>`, `--allow-net=<base URL host>`, `--allow-env` | [SAPI] `src/code-tool.ts:214-248`; [CG] `src/code-tool.ts:181-210` |
| E-21 | Child env = `process.env` merged with caller client envs | [CG] `src/code-tool.ts:212-217` |
| E-22 | Result: return value, log lines, "Error output:" lines as text blocks; non-200 is `isError`; worker terminated | [SAPI] `src/code-tool.ts:306-361` |
| E-23 | SDK proxy tracking the call path, with Fuse suggestions on a missing method | [SAPI] `src/code-tool-worker.ts:105-201` |
| E-24 | Worker: find `run`, type-check against the SDK, run with captured `console`; 400 with a template when `run` is missing | [SAPI] `src/code-tool-worker.ts:10-103`, `:222-290`; [CG] `src/code-tool-worker.ts:10-12` (`tseval` via a data URL import) |
| E-25 | `Authorization: Bearer` to the credential option; unsupported scheme throws | [SAPI] `src/auth.ts:7-28` |
| E-26 | `Basic` split to two options; per-option headers `x-mux-token-id` etc. | [MUXH] `src/auth.ts:7-42` |
| E-27 | Per-option headers only, for header API keys | [CG] `src/auth.ts:7-17` |
| E-28 | `x-stainless-mcp-client-envs` and `x-stainless-mcp-client-permissions` | [CG] `src/http.ts:31-70` |
| E-28b | Header redaction regex in request logs | [CG] `src/http.ts:128-137` |
| E-29 | 401 with `WWW-Authenticate: Bearer resource_metadata="<resource>.well-known/oauth-protected-resource"` | [MUXH] `src/http.ts:37-58` (Mux pipeline only) |
| E-30 | `/.well-known/oauth-protected-resource` with `resource`, `authorization_servers`, `bearer_methods_supported`, behind `cors()` | [MUXH] `src/http.ts:157-164`, `:245` (Mux pipeline only) |
| E-31 | Built-in instructions naming both tools, 30 s per request, about 5 minutes per run | [CG] `src/instructions.ts:43` |
| E-32 | Config instructions appended under "Additional Instructions" | [SAPI] `src/instructions.ts:73-77` |
| E-33 | `mcp-session-id` assigned and echoed | [CG] `src/http.ts:149-159` |
| E-34 | pino logger, `--log-format` default `json`, `pretty` on a TTY | [CG] `src/options.ts:77-80`, `:126-130`; `src/logger.ts` |
| E-35 | `package.json` name, `bin: { "mcp-server": "dist/index.js" }`, `@anthropic-ai/mcpb` dev dependency | [SAPI] `package.json:2`, `:50-54`; [CG] `package.json:56-58` |
| E-36 | SDK dependency `link:../../dist/` | [CG] `package.json:33`; [MUXH] `package.json:36` |
| E-36b | Leftover dependencies (`jq-web`, `tsc-multi` tarballs, `@cloudflare/cabidela`, `zod-to-json-schema`) | [SAPI] `package.json:33`, `:40`, `:47`, `:72` |
| E-37 | Build: `mcpb pack` and `mcpb sign --self-signed` into `<server name>.mcpb` | [SAPI] `build:35-56` |
| E-38 | `manifest.json`: `dxt_version 0.2`, node server, env from `user_config`, `tools_generated`, node ≥ 18 | [SAPI] `manifest.json:1-54`; [CG] `manifest.json:1-54` |
| E-40 | Dockerfile: `node:24-alpine` builder, Deno runtime, non-root user, `ENTRYPOINT ["node", …]` | [SAPI] `Dockerfile:25-79`; [CG] `Dockerfile:42-78` |
| E-40b | Stale flag comments (`--tool`, `--resource`, `--client`) | [SAPI] `Dockerfile:11-16` |
| E-41 | `denoland/deno:alpine-2.7.1` (stainlex uses the `denoPins` version instead, D192) | [SAPI] `Dockerfile:46`; [CG] `Dockerfile:42` |
| E-42 | Root `.dockerignore` keeping only `packages/mcp-server` | [SAPI] `/.dockerignore:57-59` |
| E-43 | `bin/docker-tags`: version, `latest` or the pre-release tag, major and major.minor | [SAPI] `/bin/docker-tags:1-88` |
| E-44 | `docker-mcp.yml`: release or manual trigger, `REGISTRY`, `IMAGE_NAME`, `DOCKERHUB_USERNAME` var, `DOCKERHUB_TOKEN` secret, buildx with provenance and SBOM | [SAPI] `/.github/workflows/docker-mcp.yml:1-103` |
| E-45 | Worker: `McpAgent`, `OAuthProvider`, `serverConfig.clientProperties` from client options; `/mcp` and `/sse` | [MUXH] `cloudflare-worker/src/index.ts:8-60`, `:193-197` |
| E-46 | Worker `package.json` (wrangler scripts, MCP SDK override) | [MUXH] `cloudflare-worker/package.json:1-39` |
| E-47 | `wrangler.jsonc`: durable object, KV binding with a project id, static assets | [MUXH] `cloudflare-worker/wrangler.jsonc:1-35` |
| E-48 | Worker metadata route | [MUXH] `cloudflare-worker/src/app.ts:87-96` |
| E-49 | release-please `extra-files`: both versions | [SAPI] `/release-please-config.json:63-76` |
| E-50 | `publish-npm.yml`: `contents: write`, `paths_released` `[".", "packages/mcp-server"]`, `scripts/publish-packages.ts` | [SAPI] `/.github/workflows/publish-npm.yml:19-21`, `:42-48`; `/scripts/publish-packages.ts:58-97` |
| E-51 | `gh release upload` of the `.mcpb` | [SAPI] `/.github/workflows/publish-npm.yml:50-55` |
| E-52 | Cursor deeplink button | [SAPI] `README.md:57`; [CG] `README.md:46` |
| E-53 | VS Code link through `vscode.stainless.com` | [SAPI] `README.md:64`; [CG] `README.md:53` |
| E-54 | `claude mcp add <snake mcp package>_api --env … -- npx -y <package>` | [CG] `README.md:61`; [RUN] `README.md:64` |
| E-55 | "Running remotely" and the header table | [SAPI] `README.md:98-121` |
| E-56 | An SDK README carrying an "MCP Server" section with install buttons | [CG] `src/local-docs-search.ts:3832` (the embedded Python README) |
| E-57 | `tests/options.test.ts` | [SAPI] `tests/options.test.ts:1-32` |
| E-58 | Deno ≥ 2.9 floor (the socket worker's `unix:` net grant); `DENO_PATH`, then the optional dependency; per-method extra hosts (`SDK_HOSTS`) | [MUXH] `src/code-tool-runner.ts:30-98`; `package.json:42` (worker `^3.0.0`), `:86` (`deno ^2.9.0`) |
| E-59 | `DENO_PATH` in the bundle's `user_config` and `mcp_config.env` | [MUXH] `manifest.json:31`, `:72-74` |
| E-60 | The socket worker: a Unix socket in `os.tmpdir()`, no Windows branch, `unix:<sock>` added to `--allow-net` on Deno 2.9 | `val-town/deno-http-worker` `src/DenoHTTPWorker.ts` (main, read 2026-12-24) |
| E-61 | The 2025 per-endpoint flags: `--tools` = `dynamic`, `all`, `code`; `--tool`, `--resource`, `--operation`, `--tag` and `--no-` forms; `--client`, `--capability` | [MUX25] `src/options.ts` at `bcf4b965` (read online 2026-12-24) |
| E-62 | Raw verbs on every generated client (`get`, `post`, `patch`, `put`, `delete`) | stainlex `packages/targets/typescript/runtime/src/client-base.ts:626-642` |

## U-rows

| U | Item | What is assumed | What changes if evidence differs |
|---|---|---|---|
| U-1 | `scopes_supported` in the metadata | Added as `scopes_supported` when configured ([MUXH] writes none) | One field |
| U-2 | `oauth_authorization_flow` behaviour | Built in the Worker with `@cloudflare/workers-oauth-provider` (D196); the Node server points to it; no pin shows a flow | The Worker's OAuth files |
| U-3 | That [SAPI]'s appended text is the config's `instructions` | Inferred: the text is project-specific and sits after the built-in block | The instructions builder |
| U-4 | `resources.*.mcp` under code mode upstream | No pin filters `methods.ts` by it; stainlex filters (D198) | One filter |
| U-5 | Stainless-generated status of [MUXH]'s OAuth routes and header-override flag | Stainless-derived; Mux may have added them | The routes stay; only the citation changes |
| U-6 | Worker file list from Stainless (vs Mux) | [MUXH]'s list, minus `worker-configuration.d.ts` | Worker builders |
| U-7 | Upstream sandbox limits | None enforced in any pin; stainlex enforces the stated 300 s | One constant |
| U-8 | The TypeScript SDK README's MCP section | Same shape as E-56 | One README section |
| U-9 | Default package name | `<sdk package>-mcp` (F31; [RUN]'s `@runloop/api-client-mcp`); [SAPI] and [CG] set theirs | One default in the model builder |
| U-10 | `oauth_resource_metadata` driving `requireAuthorization` | On when the key is set, off otherwise ([MUXH] defaults it off) | One condition |
| U-11 | Native Windows for the code tool | No pin runs on Windows: the worker needs a Unix socket (E-60) and Deno has none on Windows (denoland/deno#18236, open 2026-12-24); D192's stdio runner is stainlex's, proved by spike 777 | If 777 fails, a WSL message on Windows |
| U-12 | A `denoland/deno:alpine-2.9.8` image tag | Published for every Deno release; checked in 758 | One tag |
| U-13 | [MUX25]'s names and flags are Stainless's 2025 generation | That commit is `stainless-app[bot]` output (research page); not pinned, read online | Pin it in 770 |
