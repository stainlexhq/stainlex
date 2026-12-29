---
title: Decision log — phase 3, M9 (v2 design)
count: 10
revised: 2026-12-24 (challenge round)
date: 2026-12-24
---

# Decision log — phase 3, M9

These are the decisions about **stainlex**, the open-source SDK generator with the full functionality of Stainless,
for milestone M9: the generated MCP server, [F31](../02-spec/f31-mcp-server.md), as designed in the
[M9 design v2](../07-implementation/phase-3/m9-mcp-design-v2.md). The numbers D190–D199 are M9's block in the phase 3
v2 plan. **Every entry was ruled overnight on 2026-12-24 by delegation** (the user's pattern: scalable and long-term,
Stainless parity first, convert once, one generic seam, reuse, the standard tool, least brain work) and awaits the
maintainer's review. Each says what it costs if wrong. Evidence rows `E-n` are on the
[evidence appendix](../07-implementation/phase-3/m9-mcp-design-appendix-v2.md).

### D190 — The MCP writer extends the TypeScript target (ruled 2026-12-24)

A `typescript-mcp.module.ts` in `packages/targets/typescript` wires flat `mcp-*.service.ts` services, templates in
`runtime/mcp-server/`, a `mcpServer` table in the TypeScript refusal registry and a second conformance driver keyed
`mcp`. Not a new `packages/targets/mcp`: F31 is a TypeScript option, the files live in the TypeScript tree, and the
support-matrix tool treats every target directory as a configurable target.

**Cost if wrong.** Low: one module, about 20 services and a template folder move to a package.

### D191 — The generated server follows the latest Stainless local-only generation (ruled 2026-12-24)

CoinGecko's pin (`coingecko-typescript-463588d1`) sets the shape: code mode only, `execute` and `search_docs` with the
Stainless schemas, local code and docs; Docker and release files from `stainless-api-typescript-f3767175`. Hosted paths
and Mux's `remote` mode are not generated.

**Cost if wrong.** Low: an older vintage's flag values are covered by D193.

### D192 — One Deno process per call over stdio, Deno 2.9.8, installed by npm (revised 2026-12-24)

Each call spawns `deno run` (Deno = the monitor's `denoPins` 2.9.8, floor 2.9) that reads the code on stdin and writes
one JSON line, as the monitor sandbox does; no socket worker. Flags: `--no-prompt`, `--no-config`, read limited to the
package, net only to the host-side gate (D195), env limited to the SDK's names with no secret present, 512 MB heap;
300 s and 100 000-character limits. Lookup `DENO_PATH`, then the optional dependency, then `PATH`.

**Cost if wrong.** Medium: the code tool's internals diverge from the pins; installs grow by about 118 MB unless
optional dependencies are omitted.

### D193 — Every Stainless flag, environment name and query option is kept (ruled 2026-12-24)

CoinGecko's flags with `MCP_SERVER_*` names and Mux's `--client-header-overrides`. Hosted-era inputs (`stainless-sandbox`,
`stainless-api`, a hidden `--stainless-api-key` with no environment default, 2025's `--tools=dynamic`, `--client`,
`--capability`) are accepted with a one-line notice each.

**Cost if wrong.** Low.

### D194 — Stainless's MiniSearch docs search over a JSON index (revised 2026-12-24)

CoinGecko's search code, options and limits over `src/docs-index.json` and `src/readmes/*.md`, serialised by M8's
`DocsSearchService` from `context.sdkJson`, instead of a TypeScript literal; `--docs-dir` kept.

**Cost if wrong.** Low: the template can return to the literal.

### D195 — Stainless's pre-check, then a host-side gate (replaced 2026-12-24)

The substring pre-check stays for its message. A loopback gate in the Node process receives every sandbox request,
matches verb and path template against the method table, enforces the permitted set (raw verbs included), injects the
credentials and forwards to model hosts only. `execute` is read-only-annotated only for a GET-only set.

**Cost if wrong.** Medium: about three more tasks; a gate bug breaks the code tool.

### D196 — Narrow-only permission header; the OAuth flow in the Worker (revised and replaced 2026-12-24)

Per-scheme `Authorization` and per-option headers; client envs on by default, filtered, injected by the gate; the
permissions header may only narrow; `--no-client-header-overrides` drops both; protected-resource metadata and a 401
challenge on Node. `oauth_authorization_flow` is built once, in the generated Worker with
`@cloudflare/workers-oauth-provider`; Node given that key exits naming the Worker.

**Cost if wrong.** Medium: Node and Docker operators who want the flow need their own authorization server for now.

### D197 — Packaging as the pins do it, minus dead and hosted pieces (revised 2026-12-24)

npm package (`<sdk>-mcp`, `bin` `mcp-server`, only imported dependencies, two-pass `tsc`, `deno` 2.9.8 optional);
MCPB with `manifest_version: "0.3"` and `DENO_PATH` in `user_config`, `mcpb pack` and `sign --self-signed`; Docker on
`denoland/deno:alpine-2.9.8`; the Worker with the OAuth flow; release-please extra-files and a two-path publish with the
bundle upload; direct VS Code link.

**Cost if wrong.** Low per item.

### D198 — Every F31 key honoured or noted; no new key (ruled 2026-12-24)

`enable_get_agentic_help_tool` raises `Config/Deprecated` (Note, "the tool was removed"); `enable_all_resources` raises
`Config/Deprecated` (Note, "endpoint tools expose every method unless `mcp: false`"); `host.stainless` keeps
`Migration/HostedServiceKey`; `mcp: false` removes a method from every MCP surface; a differing `publish.release` raises
`Config/KeyNotApplicable`. F31's "Warning" is amended to Note, the only severity both codes allow.

**Cost if wrong.** Low.

### D199 — Endpoint tools in Stainless's 2025 vocabulary, Registry metadata, licence line (revised 2026-12-24)

`--tools=all` with `--resource`, `--operation`, `--tag`, `--tool` and `--no-` forms, names `<method>_<resource path>`
(≤ 64 characters with a hash), built in the parity lanes and run through the gate rules; `server.json` and `mcpName`
when the GitHub repository is known; the README states no AGPL obligation.

**Cost if wrong.** Low for the names; medium to remove the mode.

## Missing rulings settled in the challenge round

- **M-1.** MCP SDK v1 (`^1.32.3`) for the generated server; the Worker's `agents` pins v1. Convert in one task when a
  v1 advisory has no patched v1 release or v1.x reaches end-of-life. Cost: that one regeneration onto v2.
- **M-2.** Native Windows is supported for the code tool, through D192's stdio runner. Cost: WSL fallback if spike 777 fails.
- **M-3.** One Deno pin, `denoPins` 2.9.8, for the optional dependency, the floor check and the Docker image.
- **M-4.** The sandbox reaches only the gate; the gate forwards to the model's environment and per-operation hosts.
- **M-5.** `intent` keeps its name with a neutral description; a deliberate divergence from byte parity.
- **M-6.** A 512 MB heap cap with a named test.
- **M-7.** The Node HTTP server is stateless per request; OAuth state lives only in the Worker's KV.

## Challenge round outcome

| D# | Original | Challenge | Final | Why |
|---|---|---|---|---|
| D190 | Extend the TypeScript target | UPHOLD | Unchanged | The support-matrix tool and F31's key shape |
| D191 | CoinGecko local-only shape, code mode only | UPHOLD | Code mode by default; `intent` description neutral (M-5) | Parity of the tool list |
| D192 | deno-http-worker, hardened, Deno 2.7 | REVISE: stdio runner, Deno 2.9.8, `DENO_PATH`, heap cap | Accepted | Verified: the worker uses a Unix socket with no Windows branch and denoland/deno#18236 is open; Mux needs 2.9 with the `unix:` grant |
| D193 | Flags kept; `--stainless-api-key` silently ignored | UPHOLD (+ notice) | Accepted: notice on every hosted-era input | Errors say what happened |
| D194 | Embedded TypeScript literal | REVISE: JSON index | Accepted | Client-invisible; JSON as JSON; shared with M20 |
| D195 | Pre-check plus proxy trap | REPLACE: host-side gate | Accepted | Verified: raw verbs at `client-base.ts:626-642` bypass the trap; the key in the sandbox can leak |
| D196-a | Override headers on, opt-out flag | REVISE: narrow-only permissions | Accepted | One header could unblock a method on a public server |
| D196-b | MCP SDK proxy OAuth provider | REPLACE: Worker with workers-oauth-provider | Accepted | Verified: v2 moves the helper to a frozen legacy package; confused-deputy and replica risks |
| D197 | Pins' packaging, `dxt_version`, Docker 2.7.1 | REVISE: `manifest_version` 0.3, `DENO_PATH`, one Deno pin | Accepted | MCPB docs list 0.3 as current; Mux's bundle needs `DENO_PATH` |
| D198 | Notes for deprecated keys | UPHOLD (wording) | Accepted: wording no longer contradicts D199 | Consistency |
| D199 | `--tools=endpoints`, extras lane | REVISE: Stainless's `--tools=all` vocabulary, into parity | Accepted | Verified [MUX25] options: `dynamic`, `all`, `code` and the filters |

## Seam reconciliation applied (2026-12-25)

From the M8 challenge's seam reconciliation: D190 stands (the MCP server is a module of target-typescript; M8's
hosted `@stainlex/target-mcp` seam is deleted). M9's pages now use `ISdkModel.typescriptTarget`, `IMcpOAuth*`,
`IMcpDockerPublishingModel`, `allowedMethodPatterns` / `blockedMethodPatterns`, the property `mcp` with
`IMcpExposureModel` and `IMcpResourceExposureModel`, M8's `IDocsSearch*` entries and `DocsSearchService` read from
`context.sdkJson`, the `mcpServerDependencies` constant (M8 702), the package entry `target: 'typescript'` with a
release-asset field, and M8 726's one hosted-name list. M9 task 741 is replaced by M8 727. The generated server stays
on `@modelcontextprotocol/sdk` `^1.32.3`; M-1 is no longer shared with M11, which moved to the v2 packages.
