---
title: M9 design (v2) — the generated MCP server, F31
version: 2
status: draft 2026-12-24, ruled overnight by delegation (D190–D199), revised after the challenge round; awaiting review
milestone: M9
---

# M9 design (v2)

Stainlex is the open-source SDK generator with the full functionality of Stainless; after setup it reads
`stainlex.yml`, a superset of `stainless.yml` ([D166](../../06-decisions/decision-log-phase-3-v2.md)). Milestone M9
builds [F31, the MCP server](../../02-spec/f31-mcp-server.md): when `targets.typescript.options.mcp_server` is set,
the TypeScript SDK gains `packages/mcp-server`, a Model Context Protocol server with a code tool and a docs tool.

This page replaces [M9 design v1](m9-mcp-design-v1.md), which was written before any MCP server was pinned and is now
stale. v2 is written from four pinned Stainless MCP servers, read file by file:

| Key | Pin (`test/reference/<name>`) | What it is |
|---|---|---|
| [SAPI] | `stainless-api-typescript-f3767175` | Stainless Bot output, release 0.5.0, 2026-03-02; hosted defaults; Docker workflow |
| [RUN] | `runloop-api-client-ts-0920ed35` | Stainless Bot output of 2026-03; hosted defaults, pino logging |
| [CG] | `coingecko-typescript-463588d1` | The latest Stainless generation: local-only code and docs, `--custom-instructions-path`, `--docs-dir` |
| [MUXH] | `mux-ts-39adf9c0` | Mux's own pipeline, Stainless-derived: OAuth metadata, header-override flag, Cloudflare Worker |
| [MUX25] | `muxinc/mux-ts` at `bcf4b965` (not pinned; read online 2026-12-24) | The 2025-08-21 Stainless generation: one tool per endpoint, `--tools=all`, filters |

Paths are relative to `packages/mcp-server/` unless they start with `/` (repository root). Every file:line citation
is in the [evidence appendix](m9-mcp-design-appendix-v2.md); this page names the row (`E-n`) or the U-row (`U-n`).
The seams, keys, competitor comparison, migration, least-brain-work check, M18 obligations, security and proof are on
[design part 2](m9-mcp-design-2-v2.md). Tasks 740–789 are on the [M9 plan v2](m9-mcp-plan-v2.md).

**Target.** Stainless parity first: the same package, tools, tool schemas, flags, `MCP_SERVER_*` environment
names, auth headers, MCPB `user_config` keys and release steps, so an end user's client config keeps working unchanged.
Then the simpler and better parts the [MCP research](../../03-competitor-reference/mcp-comparison.md) recommends,
each named as stainlex's own.

---

## 0. Decisions

Each was ruled overnight by the user's pattern (scalable and long-term; Stainless parity first; convert once; one
generic seam; reuse; the standard tool; least brain work). The maintainer may overturn any. The decision log is
[decision log — phase 3, M9](../../06-decisions/decision-log-phase-3-m9-v1.md).

### D190 — The writer is an extension of the TypeScript target
- **Options.** (a) Inside `packages/targets/typescript`, as its own module file and service family; (b) a new
  `packages/targets/mcp` target; (c) a non-target package the TypeScript target composes.
- **Ruling: (a).** `typescript-mcp.module.ts` wires `mcp-*.service.ts` services (flat under `services/`, the
  placement rule); shipped templates live in `runtime/mcp-server/` under the runtime rule; the refusal rows are a
  `mcpServer` table in `typeScriptRefusalRegistry`; a second conformance driver, keyed `mcp`, ships from the same module.
- **Why.** F31 is a TypeScript option (`targets.typescript.options.mcp_server`), Stainless has no MCP edition or target
  of its own, and the files live in the TypeScript tree and need its names, package, release and npm publisher. Under
  (b) the support-matrix tool would demand a `create*Module`, a `*RefusalRegistry` and a `languageProfile` from the
  new directory, so a fake MCP language profile (`tools/generate-support-matrix.mjs:55-74`); core would need a
  hosted-writer seam merged into the host's atomic output commit; and `--skip-unsupported`'s `excludedTargets` patch
  has no Stainless-valid `mcp` target to name (seam reconciliation row 1). (c) inverts the dependency: the MCP writer needs TypeScript names.
- **Cost if wrong.** Low. A later move of one module file, about 20 services and one template folder into a package.

### D191 — The output is the latest Stainless local-only generation
- **Options.** (a) [CG]'s shape: local code execution and local docs search only, with [SAPI]'s Docker and release
  files; (b) [SAPI]'s shape with the hosted defaults swapped; (c) a stainlex shape.
- **Ruling: (a).** Code mode by default (endpoint tools only at run time, D199): `execute` and `search_docs`, with
  [SAPI]'s input schemas byte for byte except `intent`'s description (M-5) (E-10, E-14).
  File list, §1. The hosted code paths (`remoteStainlessHandler`, `fetchLatestInstructions`, `DOCS_SEARCH_URL`) and
  Mux's `remote` mode are not generated.
- **Why.** [CG] is what Stainless generated last (2026-07 and later) and needs no hosted service; [SAPI]'s defaults
  now fail, because `api.stainless.com` returns 522 ([research](../../03-competitor-reference/mcp-stainless.md)).
- **Cost if wrong.** Low. A client that relied on an older vintage's flag values is covered by D193.

### D192 — Code execution: one Deno process per call over stdio, Deno 2.9.8, installed for the user (revised 2026-12-24)
- **Options.** (a) [CG]'s `@valtown/deno-http-worker` as it is; (b) that worker plus hardening (the first ruling);
  (c) one `deno run` per call reading `{code, clientOpts}` on stdin and writing one JSON line on stdout, as the
  stainlex monitor sandbox does (`packages/monitor/src/services/deno.script-sandbox.ts`).
- **Ruling: (c)**, keeping the pins' tool schema, messages, flags and worker logic (`run` extraction, type-check,
  captured console, Fuse suggestions). Changed in the challenge round (see the decision log): the worker talks over a
  Unix socket with no Windows branch, and Deno has no Unix-socket transport on Windows (denoland/deno#18236, open), so
  every pin's code tool fails on native Windows (U-11); on Deno ≥ 2.9 the 0.0.x worker also needs `unix:<sock>` net
  permission ([MUXH] `src/code-tool-runner.ts:30-31` and its `^3.0.0` worker).
  1. **Deno pin:** the monitor's `denoPins` 2.9.8 is the one source (`packages/monitor/src/constants/deno-pins.constant.ts:15`):
     the `deno` optional dependency is `2.9.8`, a floor check refuses a Deno below 2.9 ([MUXH] `code-tool-runner.ts:30-61`),
     and the Docker runtime image is `denoland/deno:alpine-2.9.8` (U-12).
  2. **Lookup:** `DENO_PATH`, then the optional dependency, then a cross-platform `PATH` scan ([MUXH]
     `code-tool-runner.ts:66-98`; [SAPI]'s `command -v deno` fails on Windows, E-19).
  3. **Flags:** `--no-prompt --no-config --node-modules-dir=manual --allow-read=<package, node_modules, real SDK dir>
     --allow-net=127.0.0.1:<gate port> --allow-env=<SDK env names> --v8-flags=--max-old-space-size=512`. Network
     reaches only D195's host-side gate; the child's environment holds no secret (D195), so `--allow-env` lets the
     SDK read its non-secret settings and nothing else.
  4. **Limits:** 300 s wall clock (E-31's stated limit), 100 000 characters of result (E-17), 512 MB of JavaScript heap (the type
     check loads the SDK's declarations; the monitor's 128 MB is for small scripts, `script-sandbox.constant.ts:7`).
     The heap is not the whole memory: buffers and workers have their own. So the server reads the memory of the process
     from outside, four times a second, and stops it above 1 GB; code gets no start before the first reading. It is not
     exact, as the process can pass the limit between two readings. The gate ends each request after 30 s, its answer included.
  5. **Spawn seam:** `src/code-tool-runner.ts` takes its `spawn` function as a parameter, so tests count spawns.
- **Why.** Native Windows support with the transport stainlex already proves on Windows (the monitor's Deno specs);
  one Deno version across M8, M9 and the monitor; no socket. Each pin already spawns and kills a worker per call
  ([CG] `src/code-tool.ts:201`, `:333`), so nothing reuses the socket.
- **Cost if wrong.** Medium: `code-tool.ts` internals diverge from the pins (schema, messages and flags stay); the
  optional dependency adds about 118 MB unpacked on win32-x64 (`--omit=optional` and `DENO_PATH` skip it).

### D193 — Flags, environment and query options keep every Stainless name
- **Ruling.** The flags of [CG] `src/options.ts` (E-5), parsed by yargs with `.env('MCP_SERVER')`, plus [MUXH]'s
  `--client-header-overrides` (E-6). Hosted-era inputs are accepted with one stderr line each:
  `--code-execution-mode=stainless-sandbox` and `--docs-search-mode=stainless-api` run locally; a hidden
  `--stainless-api-key` flag is accepted and ignored (no environment default is read, so the banned environment name
  never appears in output); the pre-2025-12 `--tools=dynamic`, `--client` and `--capability` values are noted and
  ignored (D199).
- **Options.** (a) this; (b) only [CG]'s choices, so an old config fails at start; (c) a stainlex flag set.
- **Why.** End-user client configs embed these strings (research finding 5); errors say what happened (P11).
- **Cost if wrong.** Low. An operator who meant the hosted sandbox now runs locally and needs Deno, which D192 ships.

### D194 — Docs search: Stainless's local MiniSearch search over a JSON index (revised 2026-12-24)
- **Options.** (a) [CG]'s embedded `src/local-docs-search.ts` with the records as a TypeScript literal; (b) the same
  search code over `src/docs-index.json` and `src/readmes/<language>.md`, loaded at start; (c) v1's own ranking.
- **Ruling: (b).** Same record fields, index options, boosts, `maxResults: 10`, `maxLength: 100_000` and truncation
  line (E-15 to E-17); `--docs-dir` kept. Entries come from M8's `DocsSearchService` over `context.sdkJson` (S-3), with an example in every
  configured target's language plus `http`; the Worker imports the JSON. `search_docs` keeps the nine-language enum.
- **Why.** What the client sees is identical; JSON is stored as JSON, one serialisation is shared with M20, and a
  12 000-line literal is not type-checked and diffed per fixture. Converted once now, not "later".
- **Cost if wrong.** Low. If file-layout parity ever matters, the template returns to the literal.
- **Amended 2026-12-25 (R51).** The tool's inputs stay Stainless's (nine languages, `detail`, `javascript` answered as TypeScript). The
  ranking is stainlex's own: a match in a method's name or path always ranks above one in its description. Files are read
  from `src/` beside `dist`. README sections that call a method hidden from MCP are left out of the index.

### D195 — Method permissions: Stainless's pre-check, then a host-side gate (replaced 2026-12-24)
- **Options.** (a) [SAPI]'s substring pre-check over unanchored regex resolution (E-11, E-12); (b) (a) plus a check in
  the worker's SDK proxy (the first ruling); (c) (a) plus a host-side gate the sandbox must go through.
- **Ruling: (c).** For each call the Node process opens a loopback listener, the **gate**. The sandbox's SDK gets
  `baseURL` = the gate and a `fetch` wrapper that rewrites any absolute URL on another model host to
  `/__host/<host>/<path>`. The gate matches `(verb, path template)` against `src/methods.ts`, refuses calls outside
  the permitted set (raw `client.get(path)` calls that match no method are refused whenever permissions are
  restricted), injects the credentials from the server's own client, and forwards to the real host. Credentials never
  enter the sandbox. The pre-check and its message stay for parity. `execute` gets `readOnlyHint: true` only when the
  permitted set is GET-only, which the gate now makes true
  for an API whose GET requests change nothing. The gate judges the method that is sent. It refuses the names by which an
  API may take another one in a header, the query, a form or the top level of JSON; an API with a way of its own to choose a method is not covered.
- **Why.** The proxy trap was bypassable: the SDK exposes raw verbs (`packages/targets/typescript/runtime/src/client-base.ts:626-642`),
  and with the key in the sandbox, injected code could `fetch` the host directly or leak the key through API data.
  Cloudflare's Code Mode keeps keys with the supervisor. The gate also settles which hosts may be reached (M-4).
- **Cost if wrong.** Medium: about three more tasks (777–779); a gate bug breaks the code tool, which conformance
  pins; streaming and binary pass-through need their own tests. The README still names scoped keys as the strongest
  control.

### D196 — HTTP auth and header overrides (revised); the OAuth flow lives in the Worker (replaced 2026-12-24)
- **Ruling.** `Authorization: Basic | Bearer` and one `x-<api>-<option>` header per credential option, generated from
  the model (E-25 to E-27). `x-stainless-mcp-client-envs` stays on by default, filtered to the SDK's env names; the
  gate injects those values, never the sandbox (D195). `x-stainless-mcp-client-permissions` is **narrow-only**: it may
  add blocked methods or remove allowed ones, never widen the operator's set ([CG] `src/http.ts:44-70` widens with no
  check). `--no-client-header-overrides` drops both (E-6). With `oauth_resource_metadata`,
  `/.well-known/oauth-protected-resource` and a 401 `WWW-Authenticate` challenge (E-29, E-30; U-1, U-10).
  `oauth_authorization_flow` is implemented once, in the generated **Worker**, with `@cloudflare/workers-oauth-provider`
  (its own authorization server, consent page, KV storage, PKCE, its own tokens). The Node server given that key exits
  at start with one line naming the Worker and the metadata route (U-2).
- **Options (OAuth flow).** (a) the MCP SDK's `ProxyOAuthServerProvider` (the first ruling); (b) the Worker.
- **Why.** The SDK's proxy helpers moved to a frozen, deprecated `server-legacy` package in v2; a static-client proxy
  is the MCP confused-deputy case, passes upstream tokens through, and loses state across restarts and replicas.
  Narrow-only overrides close the one-header escalation while still serving a trusted proxy.
- **Cost if wrong.** Medium: an operator who wants the flow on Node or Docker needs their own authorization server
  until a Node implementation lands; a proxy that relied on widening starts the server with wider flags instead.

### D197 — Packaging: npm, MCPB, Docker, Worker, release, as the pins do them (revised 2026-12-24)
- **Ruling.**
  1. **npm**: name from `package_name`, default `<sdk package>-mcp` (U-9); `bin: { "mcp-server" }` (E-35); the SDK as
     `link:../../dist/` (E-36); only imported dependencies, so [SAPI]'s leftovers (E-36b) are not written; built by
     stainlex's two-pass `tsc` (`sdk-build-script.constant.ts`); `deno` 2.9.8 optional (D192).
  2. **MCPB**: `manifest.json` with `manifest_version: "0.3"` (the current MCPB field; the pins' `dxt_version` is the
     older name), every credential environment variable in `user_config`, plus `DENO_PATH` as a `file` field, because a
     bundle never carries Deno ([MUXH] `manifest.json:31`, `:72-74`); `mcpb pack` then `mcpb sign --self-signed`
     (E-37), and the README says it is self-signed.
  3. **Docker** with `publish.docker`: the two-stage Dockerfile on `denoland/deno:alpine-2.9.8`, `/.dockerignore`,
     `/bin/docker-tags`, `/.github/workflows/docker-mcp.yml` (E-40 to E-44), with current flags in its comments.
  4. **Worker** with `generate_cloudflare_worker`: [MUXH]'s `cloudflare-worker/` (E-45 to E-48) plus D196's OAuth flow,
     without `worker-configuration.d.ts` (its `cf-typegen` script writes it); README step 1 is
     `wrangler kv namespace create`.
  5. **Release**: release-please `extra-files` for both versions and a two-path npm publish with the bundle upload
     (E-49 to E-51), through M8 v2's multi-package release seam (S-6).
  6. **README install links**: Cursor's deeplink (E-52); VS Code's own `vscode:mcp/install?` URL instead of
     `vscode.stainless.com` (E-53); `claude mcp add` (E-54).
- **Why.** Each item is the pins' standard tool; the changes remove dead or hosted pieces and the 2.7/2.9 mismatch
  [MUXH] ships (`Dockerfile:42` against `code-tool-runner.ts:30`).
- **Cost if wrong.** Low per item; if a Claude Desktop build rejects `manifest_version`, fall back to `dxt_version`.

### D198 — Config keys: every F31 key honoured or noted, no new key
- **Ruling.** All F31 keys honoured. `enable_get_agentic_help_tool` raises `Config/Deprecated` (Note: "the tool was
  removed"); `enable_all_resources` (Honcho sets it) raises `Config/Deprecated` (Note: "endpoint tools expose every
  method unless `mcp: false`"); `host.stainless` keeps `Migration/HostedServiceKey` (Note). `mcp: false` removes a method
  from `src/methods.ts`, the permitted set, the docs index and endpoint tools; `tags`, `tool_name` and `description`
  feed the docs index and D199's endpoint tools. A differing `mcp_server.publish.release` raises
  `Config/KeyNotApplicable` (Warning). Both tools off stays `MCP/NoToolsEnabled` (Error).
- **Why.** F31 asks for Warnings, but both codes allow only Note (`stainless-diagnostics.constant.ts:26`,
  `stainlex-diagnostics.constant.ts:24`). One release-please package ships both packages (E-49).
- **Cost if wrong.** Low.

### D199 — Endpoint tools in Stainless's 2025 vocabulary (revised, now parity); Registry metadata; licence line
- **Ruling.**
  1. `--tools=all` (and query `tools=all`) lists one tool per exposed method, with the 2025 Stainless filters
     `--resource`, `--operation=read|write`, `--tag`, `--tool` and their `--no-` forms ([MUX25] `src/options.ts`
     at `bcf4b965`, U-13). Names follow `<method>_<resource path>` (`create_video_assets`), or `tool_name`, cut to 64
     characters with a stable 6-character hash; `readOnlyHint` for GET, `destructiveHint` for DELETE. Calls run in
     process through the same gate rules as the code tool, with no Deno. The Worker serves them beside docs. Built in
     the parity lanes, so goldens are written once.
  2. `server.json` (MCP Registry) and `mcpName` when the model carries a GitHub production repository.
  3. The README states the output carries no AGPL obligation ([D128](../../06-decisions/decision-log-phase-2-close.md)).
- **Why.** 2025-vintage client configs and permission allow-lists use these names; `tags` gets a real effect; no key.
- **Cost if wrong.** Low for the names (one string table); medium to remove the mode (about four tasks).

## Missing rulings settled in the challenge round

| # | Ruling | Why | Cost if wrong |
|---|---|---|---|
| M-1 | MCP SDK **v1** (`@modelcontextprotocol/sdk` `^1.32.3`, seeded at 1.32.3, S-4); convert to v2 in one task when a v1 advisory ships with no patched v1 release or v1.x is announced end-of-life (v1's fix guarantee runs to about 2027-01-27) | The pins and the Worker's `agents` library pin v1 exactly ([MUXH] `cloudflare-worker/package.json:21-37`); v1.29+ and v2 negotiate the same protocol list; no deprecated v1 helper is used now (D196) | A later regeneration onto v2 for protocol 2026-07-28, one stack task |
| M-2 | **Native Windows supported** for the code tool | D192's stdio transport; proved by the gate's Windows run (749, 777) | If the spike fails, Windows falls back to WSL with a clear message |
| M-3 | **One Deno pin**, `denoPins` 2.9.8, read by the optional dependency, the floor check and the Docker template | D192 | A Deno bump re-seeds once for all three users |
| M-4 | **Hosts**: the model's environment hosts plus per-operation server hosts, reached only through the gate | D195 | An unmodelled host fails with a gate error naming it |
| M-5 | `intent` keeps its name; its description becomes "The task you are trying to perform." | Stainlex sends it nowhere, so "used for improving the service" would be false (deliberate divergence from E-10) | One string |
| M-6 | JavaScript heap cap 512 MB, and 1 GB for the process, watched from outside; named test `it('stops a run at the heap limit')` | D192 | One constant |
| M-7 | The Node HTTP server stays stateless per request (a new server per POST, E-2), so replicas scale; OAuth state lives only in the Worker's KV | D196 | README states session ids are log correlation only |

---

## 1. What is generated

`TypeScriptWriter.write` appends these files only when `model.typescriptTarget.mcpServer` is non-null, so a config without
`mcp_server` gives byte-identical output (D190). **T** is a runtime template copied with placeholder renames;
**S** is written by a service from the model.

| File | How | What decides its content | Evidence |
|---|---|---|---|
| `package.json`, `tsconfig*.json`, `jest.config.ts` | S | package name, SDK name, S-4 pins | E-35, E-36 |
| `build`, `scripts/*.cjs` | T | SDK name | E-37 |
| `manifest.json` | S | credential env names, `DENO_PATH` | E-38 |
| `README.md` | S | [part 2](m9-mcp-design-2-v2.md) | E-52 to E-56 |
| `src/index.ts`, `src/stdio.ts`, `src/util.ts`, `src/logger.ts`, `src/types.ts` | T | SDK import name | E-1 to E-4 |
| `src/options.ts` | T | D193, D199 | E-5, E-6 |
| `src/server.ts` | S | server name `<snake sdk package>_api` (E-7), client options | E-7 to E-9 |
| `src/instructions.ts` | S | built-in text, `instructions` appended | E-31, E-32 |
| `src/methods.ts` | S | exposed methods, verb, path template, host | E-11, E-12 |
| `src/code-tool.ts`, `src/code-tool-types.ts`, `src/code-tool-runner.ts`, `src/deno-path.ts` | S, T | prompt, D192 | E-10, E-18 to E-22 |
| `src/code-tool-worker.ts` | S | SDK class, Fuse method list, stdio loop | E-23, E-24 |
| `src/code-gate.ts` | S | D195: method table, hosts, credential injection | none (stainlex) |
| `src/docs-search-tool.ts`, `src/local-docs-search.ts`, `src/docs-index.json`, `src/readmes/*.md` | T, S | S-3 records | E-14 to E-17 |
| `src/auth.ts`, `src/http.ts` | S | schemes, options, metadata, overrides | E-25 to E-30 |
| `src/endpoint-tools.ts` | S | D199 | U-13 |
| `tests/options.test.ts` | T | — | E-57 |
| `Dockerfile`, `/.dockerignore`, `/bin/docker-tags`, `/.github/workflows/docker-mcp.yml` | S | `publish.docker` | E-40 to E-44 |
| `cloudflare-worker/**` | S | `generate_cloudflare_worker`, `oauth_authorization_flow` | E-45 to E-48 |
| `server.json` | S | D199 | none (stainlex) |

The SDK's own README gains an "MCP Server" section with the install buttons when the package exists (U-8).

## 2. Runtime behaviour in one view

- **Start.** `npx -y <package>` runs stdio; `--transport=http --port 3000` or `--socket <path>` serves Streamable HTTP
  at `/` (POST; GET and DELETE answer 405), `/health`, and the metadata route when configured (E-2, E-28).
- **Tools.** `execute` and `search_docs`, both on unless `enable_*_tool: false` or `--no-tools`; none left exits 1
  with "No tools match the provided filters." (E-3). `--tools=all` adds D199's endpoint tools.
- **A code call.** Pre-check (D195) → resolve Deno (D192) → open the gate → spawn `deno run` with the flags, write
  `{code, clientOpts}` on stdin → the worker extracts `run`, type-checks it, runs it with captured `console`, every
  request through the gate → one JSON line back as text blocks, `isError` on failure → gate closed, process killed.
- **A docs call.** In-process MiniSearch over `docs-index.json`, the READMEs and `--docs-dir` (E-15 to E-17).
- **Credentials.** stdio: the SDK's environment variables, held by the Node process. HTTP: headers (D196), else the
  server's environment. The sandbox never holds them (D195).
- **Instructions.** Built-in text naming both tools and the limits, then the config's `instructions` under
  "Additional Instructions" (E-31, E-32; U-3); `--custom-instructions-path` replaces both.
