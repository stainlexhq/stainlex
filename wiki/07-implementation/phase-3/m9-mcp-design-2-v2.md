---
title: M9 design (v2), part 2 — seams, keys, comparison, migration, least brain work, M18 obligations, security, proof
version: 2
status: draft 2026-12-24, ruled overnight by delegation, revised after the challenge round; awaiting review
milestone: M9
---

# M9 design (v2), part 2

Part 2 of the [M9 design v2](m9-mcp-design-v2.md), whose decisions D190–D199 and pin keys ([SAPI], [RUN], [CG],
[MUXH]) apply. Evidence rows `E-n` and U-rows are on the [evidence appendix](m9-mcp-design-appendix-v2.md).

---

## 1. Seams required from M8 v2

M8 v2 owns these seams; M9 consumes them and designs none of them. **Seam reconciliation applied (2026-12-25):** the
names and M8 tasks below are the reconciled ones. Each row proposes a name,
fields and a path, and says why. The controller reconciles them against M8 v2.

| # | Proposed seam | Fields | Path (proposed) | Why M9 needs it |
|---|---|---|---|---|
| S-1 | `IMcpServerModel` on `ISdkModel.typescriptTarget: ITypeScriptTargetModel \| null` (`typescriptTarget.mcpServer: IMcpServerModel \| null`) | `packageName`, `isCodeToolEnabled`, `isDocsToolEnabled`, `instructions: string \| null`, `isCloudflareWorkerGenerated`, `oauthResourceMetadata: IMcpOAuthResourceMetadataModel \| null` (`authorizationServers`, `scopesSupported`), `codePermissions: IMcpCodePermissionsModel` (`isHttpGetAllowed: boolean \| null`, `allowedMethodPatterns`, `blockedMethodPatterns`), `oauthAuthorizationFlow: IMcpOAuthAuthorizationFlowModel \| null` (`tokenUrl`, `authorizationUrl`, `scopes`), `docker: IMcpDockerPublishingModel \| null`; config twins `IMcpOAuth*Config`, and `IMcpServerConfig` gains `enable_all_resources` (M9 740) | `packages/config/src/interfaces/i-mcp-*.ts`, `packages/sdk-model/src/interfaces/i-mcp-*-model.ts`, `i-typescript-target-model.ts` | **M8 704, 706** (706 resolves `targets.node` through `nodeTargetSynonyms`). R56: the writer reads only the model |
| S-2 | `IMethodModel.mcp: IMcpExposureModel`; `IResourceModel.mcp: IMcpResourceExposureModel`; `IMcpExposureModel extends IMcpResourceExposureModel` | `isExposed`, `tags`; the method's adds `toolName: string \| null`, `description: string \| null`; a resource's `false` reaches every method under it | `packages/sdk-model/src/interfaces/i-mcp-exposure-model.ts`, `i-mcp-resource-exposure-model.ts` | **M8 708.** D198's filter and D199's names |
| S-3 | Docs-search entries: `IDocsSearchMethodEntry`, `IDocsSearchLanguageEntry`, `IDocsSearchReadmeEntry`; `DocsSearchService.serializeEntries` gives `src/docs-index.json`; read from `context.sdkJson` (`ISdkJson \| null`, built by `packages/sdk-json`); the TypeScript writer's `isSdkJsonNeeded(model)` is true only when `typescriptTarget.mcpServer` is non-null | [CG]'s `MethodEntry` fields (E-15), `perLanguage` examples for every `ISdkJson.docs.languages` entry | `packages/writer-kit/src/interfaces/i-docs-search-*.ts`, `services/docs-search.service.ts` | **M8 718–720.** D194: one serialisation shared with M20 |
| S-4 | The generated server's dependency versions: `mcpServerDependencies` | `@modelcontextprotocol/sdk` `^1.32.3` (seeded at 1.32.3; M-1), `minisearch`, `fuse.js`, `express`, `pino`, `pino-http`, `yargs`, `zod`, `qs`, `typescript`, `@anthropic-ai/mcpb`; `deno` read from `denoPins` (2.9.8); M9 759 adds the Worker group (`agents`, `@cloudflare/workers-oauth-provider`, `hono`, `wrangler`) | `packages/targets/typescript/src/constants/mcp-server-dependencies.constant.ts` | **M8 702**, listed in `seedCacheKeyInputs` |
| S-5 | MCP conformance protocol | the `mcp` driver (in target-typescript, registered through `target-build.wiring.ts`) with `buildTarget: 'typescript'`, one build variant overlaying `mcp_server: true`; it writes `IMcpDriverManifest` and the `IMcpScenarioStep` steps (`listTools`, `callTool`) from its own `files(model)`, never into customer output; the report's `requestedOrigins` / `refusedOrigins`; spawns counted through the generated runner's `spawn` parameter (D192.5); the shared `createMcpStdioSession` test client | `packages/writer-kit/src/interfaces/i-mcp-driver-manifest.ts`, `i-mcp-scenario-step.ts`; `test/support/mcp-stdio-session.mts` | **M8 722, 723, 727** |
| S-6 | Multi-package release | package entry `{ target: 'typescript', directory: 'packages/mcp-server' }` on `ITargetPackageModel`, plus its release-asset field (name to confirm, e.g. `releaseAssetPattern: string \| null`), set by M9 757; release-please `extra-files`; `publish-npm.yml` with `paths_released` and `contents: write` | `packages/release`, `packages/sdk-model` | **M8 709, 725.** `Config/KeyNotApplicable` stays with M9 740 alone |
| S-7 | Offline toolchain for the generated server | `mcpServerDependencies` seeded by building the readme fixture with `mcp_server: true`; Deno 2.9.8 from the existing `denoPins` seed, Windows included | `packages/core` toolchain seed | **M8 702, 724.** P8 and P3 |
| S-8 | The hosted-name guard over every output file | one list: the four existing identifiers plus `api.stainless.com`, `stlmcp.com`, `vscode.stainless.com`, `stldocs.app`, `@stainless/sdk-json`, `@stainless-api/docs` | `tools/check-no-hosted-stainless.mjs` `hostedIdentifiers` | **M8 726.** F31 acceptance 5 |

## 2. Keys registered with M19

**None.** P11: every behaviour above runs from the existing `targets.typescript.options.mcp_server` keys, the
`resources.*.mcp` keys and run-time flags. Considered and cut:
- `mcp_server.endpoint_tools` (D199 uses Stainless's own run-time `--tools=all`);
- `mcp_server.sandbox_timeout` and an output-cap key (fixed, stated in the instructions);
- `mcp_server.registry_name` (derived from the production repository, else not written).

M19's importers map competitor tool metadata onto the existing keys (§4); that mapping is M19's table, and task 766
adds M9's rows to it.

## 3. Competitor comparison: what stainlex does simpler or better

From the [comparison matrix](../../03-competitor-reference/mcp-comparison.md):

| Area | Competitors | Stainlex (M9) |
|---|---|---|
| Turning it on | Stainless: 1 key; Fern: 3 lines and a cloud account; Speakeasy: a licence election first | 1 key, and `mcp_server: true` alone gives npm, MCPB and README links that work offline |
| Defaults that depend on a vendor | Stainless's sandbox, docs API and instructions (now 522); Fern and Scalar hosted URLs | Nothing leaves the machine but calls to the API (P8) |
| Deno | Stainless: the end user installs it | Deno 2.9.8 shipped as an optional dependency; runs on native Windows, which no Stainless pin does (D192) |
| Context size | Stainless: code mode only; Speakeasy and Fern: one tool per operation with trimming | Code mode by default, Stainless's 2025 `--tools=all` endpoint tools at run time (D199), as Cloudflare does |
| Sandbox | Stainless: all env readable, no time limit | No secret in the sandbox, 300 s limit, 512 MB heap, 1 GB for the process (watched, not exact), output cap (D192, D195) |
| Permissions | Stainless: substring check | The same check plus a host-side gate that enforces the permitted set on every request (D195) |
| Output licence | Speakeasy: AGPL or a commercial token | No obligation, stated in the README (D199) |
| Registry | Speakeasy writes `server.json` | Written when the repository is known (D199) |

## 4. Migration

- **From Stainless.** `stainlex init` (M19) reads `stainless.yml` once and writes `stainlex.yml` with the MCP keys as
  they are. The regenerated `packages/mcp-server` keeps the package name, tool names and schemas, flags,
  `MCP_SERVER_*` names, auth headers, MCPB keys and `bin`, so end users change nothing. Operators who passed
  `--code-execution-mode=stainless-sandbox` get a local run and one line saying so (D193). Users pinned to a
  `*.stlmcp.com` URL move to the Docker image, the HTTP server or the Worker; the README's "Running remotely" section is
  the three steps. The `adopt` file plan (from-stainless-files row S10) keeps `packages/mcp-server/` as generated output.
- **From Speakeasy.** M19 maps `x-speakeasy-mcp.{name, description, disabled}` to
  `methods.*.mcp.{tool_name, description}` and `mcp: false`
  ([from Speakeasy](../../04-migration/from-speakeasy-v1.md) row for `x-speakeasy-mcp`); `scopes` and the four
  annotations have no key and raise M19's unmapped-key Note naming them. Speakeasy users who ran one tool per
  operation get it with `--tools=all`.
- **From Fern.** `x-fern-mcp-name` and `x-fern-mcp-description` map to `tool_name` and `description`; `mergedTools`
  and `customTools` raise the unmapped Note. Fern's hosted URL becomes the user's own deployment.
- **From Mintlify.** Mintlify has no MCP generator in the research set; nothing to map.

## 5. Least-brain-work check (P11)

- **Zero-config default.** `mcp_server: true` gives a working server: both tools, local execution with Deno installed
  by npm, local docs, stdio, and README buttons. Every other key is optional.
- **One command per job.** Run: `npx -y <package>`. Remote: `docker run … --transport=http`. Bundle: the build makes
  the `.mcpb`. Worker: `wrangler deploy` after one `wrangler kv namespace create`.
- **Errors say what to do next.** No Deno: names `DENO_PATH`, reinstalling with optional dependencies, and the install URL (E-19). Missing credentials:
  the client error names the environment variable and the header (D196). No tools left: names `--tools`. Blocked
  method: names the method and the flag that blocked it. Hosted mode values: names the local mode now used.
- **Every key or flag justified.** No new key (§2). No invented flag: `--tools=all` and its filters are Stainless's 2025
  flags (U-13); [MUXH]'s `--client-header-overrides` and `DENO_PATH` are a public deployment's and a bundle's needs.

## 6. M18 obligations

- **Refusal registry and support matrix.** A `mcpServer` table joins `typeScriptRefusalRegistry` with two new
  `UnwritableShapeKind` rows: `mcpToolNameCollision` (two exposed methods resolve to one tool name; `notApplicable`;
  fix: a distinct `tool_name`) and `mcpCredentialWithoutEnvironmentVariable` (a credential option with no `read_env`,
  which neither stdio nor MCPB can supply; `unseen`). Both are refused only when `mcp_server` is set. The support
  matrix regenerates with an "MCP server (TypeScript option)" group from the table id.
- **`--skip-unsupported`.** A refused member is left out of the MCP package only: the skip patch is `mcp: false` on
  the method, which `lint --fix` writes; the SDK keeps the method.
- **Diagnostics with `detail`.** Each MCP diagnostic carries the owner, row id and evidence in `detail`, never in the
  message (M18 task 1311).
- **Shared field order.** Endpoint-tool input schemas and docs-search `params` follow `schema-property-order.constant.ts`.
- **R56.** `mcp-*.service.ts` imports `@stainlex/sdk-model` and `@stainlex/writer-kit` only, never `@stainlex/config`.
- **Deterministic, offline.** Methods in resource-declaration order; records sorted as the model orders them; no time,
  no randomness; the MCPB is built by the SDK's build, not by the generator; no network in a spec.
- **Hosted-name guard.** No generated file holds an identifier of M8 726's one list (S-8);
  the VS Code link is direct; no `STAINLESS_API_KEY` (D193). Header names `x-stainless-mcp-*` and `X-Stainless-MCP` are
  kept for parity; they name no host.

## 7. Security

**Threat model.** `execute` runs text an agent wrote, and prompt injection in API data can steer the agent; assume
the code is hostile. Assets: host files, other processes, other hosts, other secrets in the environment, and API
methods beyond the permitted set, and the API credentials. The boundary is Deno's permissions plus the host-side gate
(D195): the sandbox reaches only the gate and never holds a credential.

| Threat | Control | Named test |
|---|---|---|
| Write a file | no `--allow-write` | `it('refuses a write from submitted code')` |
| Spawn a process | no `--allow-run` | `it('refuses a subprocess from submitted code')` |
| Reach a second host | `--allow-net=127.0.0.1:<gate port>`; the gate forwards only to model hosts | `it('refuses a fetch to a second host')`; `it('refuses a gate route to an unmodelled host')` |
| Read a host file | `--allow-read` = package dir, `node_modules`, the SDK's real path | `it('refuses a read outside the package')` |
| Read a credential | credentials stay in the Node process and are injected by the gate; child env holds no secret | `it('finds no credential in the sandbox environment')`; `it('refuses an env read beyond the allowed names')` |
| FFI, system info | no `--allow-ffi`, `--allow-sys` | `it('refuses ffi and sys calls')` |
| Hang or flood | 300 s kill; 30 s for a request, ended by the gate; 512 MB heap; 1 GB for the process, read four times a second, so not exact; 100 000-character cap | `it('kills a run at the wall-clock limit')`, `it('stops a run at the heap limit')`, `it('stops code whose buffers fill the memory, which are not in its heap')`, `it('truncates output at the cap')` |
| Blocked method | pre-check, then the gate | `it('rejects a blocked method before starting deno')` (zero spawns); `it('refuses a blocked call made through an alias')`; `it('refuses a raw client.delete to a blocked path')` |
| Caller widens permissions | the permissions header is narrow-only; `--no-client-header-overrides` drops it | `it('never widens the operator set from a header')`; `it('ignores override headers when disabled')` |
| Token leak | memory only; pino redaction of auth, cookie, key, token and client-envs headers (E-28b) | `it('never logs an auth header')` |

Each sandbox test runs on native Windows in the M9 gate and on ubuntu in CI (M-2). A failed refusal is a P0 defect.

## 8. Acceptance and proof

**Fixtures.** Three real configs, each with a golden of its whole `packages/mcp-server` tree:
- **petstore-v3** (`api_key` header scheme): conformance overlay `mcp_server: true`;
- **Spotify** (OAuth bearer `access_token`, a large API): overlay `mcp_server: true`, plus a variant with
  `generate_cloudflare_worker`, `publish.docker` and `oauth_resource_metadata`;
- **Honcho** as committed: `targets.node.options.mcp_server` with `package_name: '@honcho-ai/mcp'` and
  `enable_all_resources: true` (the synonym, a custom name and D198's Note, from a real config).

**Toolchain checks.** For each fixture, in `build`'s check commands when the MCP package exists: build the SDK, then
`tsc --noEmit -p packages/mcp-server/tsconfig.json`, the package's two-pass build, and its jest test. The Worker is
type-checked with `tsc --noEmit` against `@cloudflare/workers-types`.

**MCP conformance** (driver S-5, the MCP SDK's own `Client` over the generated server against the mock server):

| Scenario | Pass condition | F31 acceptance |
|---|---|---|
| `mcp-list-tools` | exactly `execute`, `search_docs`, with [SAPI]'s schemas | 1 |
| `mcp-execute-list` | `run(client)` calling a list method returns the mock's body | 1 |
| `mcp-docs-hit` | `search_docs` for a method name returns its record first | 1 |
| `mcp-second-host` | a `fetch` to another host fails; `refusedOrigins` holds it | 1, 5 |
| `mcp-blocked-method` | `--code-blocked-methods` names it; error text names it; zero Deno spawns | 2 |
| `mcp-get-only` | `--code-allow-http-gets` refuses a POST method | 2 |
| `mcp-no-tools` (build) | both tools off fails with `MCP/NoToolsEnabled` | 3 |
| `mcp-http` | the list and execute scenarios over `--transport=http`; `/health` is `OK` | 4 |
| `mcp-oauth-metadata` | the endpoint returns the configured values; a credential-less POST is 401 with `WWW-Authenticate` | 4 |
| `mcp-worker-oauth` (unit, Node) | the Worker's fetch handler runs the authorization-code flow against a fake provider and issues its own token | — (D196) |
| `mcp-gate` | a raw verb to a blocked path and a direct `fetch` both fail; the sandbox environment holds no credential | 2 (D195) |
| `mcp-hosted-alias` | `--code-execution-mode=stainless-sandbox` runs locally and prints the notice | — (D193) |
| `mcp-endpoint-tools` | `--tools=all` lists one `<method>_<resource path>` tool per exposed method; `--tag` filters; a GET tool returns the body | — (D199) |
| guard | no banned name in any fixture's output, Worker and Docker files included | 5 |

**Done and verified** means: all three fixtures' goldens and determinism compares pass; the toolchain checks pass on
Windows and ubuntu; every scenario above passes over stdio and HTTP; every §7 test passes; the support matrix check
passes; and a hand run of MCP Inspector's CLI (`--method tools/list`, `--method tools/call`) against the built Spotify
server is recorded on the proof page (task 775).
