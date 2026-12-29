---
title: MCP server generation — comparison matrix
sources:
  - https://github.com/stainless-api/stainless-api-typescript/tree/f376717582db924699ab47310c3ef1e764a275f4/packages/mcp-server
  - https://github.com/muxinc/mux-ts/tree/v14.0.0/packages/mcp-server
  - https://github.com/Modern-Treasury/modern-treasury-node/commit/f01e05f6
  - https://www.speakeasy.com/docs/standalone-mcp/build-server
  - https://www.speakeasy.com/docs/ai-control-plane/mcp-gateway/building-servers
  - https://github.com/speakeasy-api/openapi-generation/tree/92e4527d88ba2873835d25cba76c5a3a9650f6ba/templates/templates/mcp-typescript
  - https://buildwithfern.com/learn/mcp-generator/get-started/quickstart
  - https://buildwithfern.com/learn/mcp-generator/get-started/configure
  - https://buildwithfern.com/pricing
  - https://github.com/cloudflare/mcp/tree/616f5db42c1cb2eecf39d5d3abcbd20541346ca6
  - https://github.com/harsha-iiiv/openapi-mcp-generator/tree/835374e1dea8d984d1cae697c287f72dbca45fd7
  - https://scalar.com/products/agent/mcp
  - https://gofastmcp.com/integrations/openapi
  - https://www.apimatic.io/blog/november-2025-product-highlights
retrieved: 2026-12-24
---

# MCP server generation — comparison matrix

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page compares how competitors generate MCP servers from an API
description, and ends with recommendations for stainlex's MCP design (feature [F31](../02-spec/f31-mcp-server.md)),
as required by [P11 and P12](../01-principles/principles.md).

Every cell traces to the detail pages, which carry the citations, all retrieved 2026-12-24:
[Stainless](mcp-stainless.md), [Speakeasy](mcp-speakeasy.md), [Fern](mcp-fern.md), [others](mcp-others.md).
Cells marked "?" are UNCONFIRMED.

## Matrix — what and how

| | Stainless (generated, ≤ 2026-04) | Speakeasy standalone | Speakeasy hosted | Fern MCP Generator | Cloudflare API server | openapi-mcp-generator | Scalar hosted | FastMCP `from_openapi` |
|---|---|---|---|---|---|---|---|---|
| Output | `packages/mcp-server` inside the TS SDK repo | Separate TS repo | Hosted URL | Hosted URL, or zip with TS project | Hosted URL (Cloudflare's own API) | Separate TS project | Hosted URL | Runtime server, no code |
| Config | `stainless.yml` `targets.typescript.options.mcp_server` | `gen.yaml` `mcp-typescript` + `x-speakeasy-mcp` | Dashboard + `x-speakeasy-mcp`/`x-gram` | `sdk-config.yml` `language: mcp` + `x-fern-mcp-*` | n/a | CLI flags + `x-mcp` | Dashboard | Python code |
| Steps to first server (owner) | TS target, 1 key, npm release | install CLI, `quickstart --mcp`, elect licence, publish | upload spec, curate, OAuth | install CLI, 3 YAML lines, `fern generate` | n/a | 1 command | upload spec, pick tools | ~5 lines of Python |
| Default tool design | Code mode: `execute` + `search_docs` | One tool per operation | One per operation; code mode available | One per operation | Code mode: `search` + `execute` + `docs` | One per operation | One per operation | One per route |
| Context-size answer | Code mode only (per-endpoint removed 2025-12-18) | `--mode dynamic` meta-tools, scopes, `--tool` | Tag filters, code mode | Toolsets per tag, merged tools, 16 KB schema trimming | Code mode; `?codemode=false` gives ~3,000 tools | Tag/operation filters | Dynamic mode: search + execute | Route maps |
| Tool-level metadata | `resources.*.mcp` keys (no effect since 2025-12) | name, title, scopes, 4 annotations, disabled | renames, confirm flag, tags | name, description, dispatch value | n/a | `x-mcp` include, annotations | per-op search/execute toggles | `mcp_names`, tags |
| Annotations | `readOnlyHint` on docs tool only | from extension (defaults destructive) | inferred from method | ? | ? | read-only/destructive/idempotent | ? | ? |
| Local auth | SDK env vars | env vars or flags | n/a | env vars (zip stdio) | n/a | env vars, fail closed | n/a | `httpx` client |
| Remote auth | headers per scheme; OAuth protected-resource metadata; Worker with own OAuth consent | OAuth: DCR, proxy, client credentials, token | IdP or Speakeasy as auth server | headers pass-through, or OAuth sign-in (DCR/CIMD, JWT checks, token exchange) | OAuth or Bearer token, scope challenge | `--inbound-auth bearer`, header passthrough | stored creds, OAuth, OAuth passthrough | headers forwarded |
| Transports | stdio, Streamable HTTP, Worker (`/mcp`, `/sse`) | stdio, SSE (`start`); Streamable HTTP (`serve`); Worker | HTTP ? | Streamable HTTP; stdio in zip project | Streamable HTTP | stdio, SSE, Streamable HTTP, Worker | HTTP | stdio, HTTP |
| Packaging | npm, MCPB, Docker, Worker, README deeplinks | npm, MCPB, Worker, MCP Registry `server.json` | install page, plugins | hosted URL, zip | URL | plain project | URL | Python app |
| Hosting | self (hosted options dead) | self | Speakeasy | Fern (zip: self) | Cloudflare | self | Scalar | self |
| Code execution | Deno subprocess (local); hosted sandbox dead | none | sandbox (hosted) | none | Cloudflare sandbox | none | none | none |

## Matrix — cost, licence, lock-in, leaving

| | Stainless | Speakeasy standalone | Speakeasy hosted | Fern | Cloudflare | openapi-mcp-generator | Scalar | FastMCP |
|---|---|---|---|---|---|---|---|---|
| Generator licence | proprietary, service shut | AGPL-3.0 | Gram core AGPL-3.0 | CLI Apache-2.0; MCP generator runs in Fern's cloud | Apache-2.0 | MIT | proprietary | Apache-2.0 |
| Output licence | SDK repo's own | **must elect AGPL-3.0-only or commercial token** | n/a | ? | n/a | user's | n/a | n/a |
| Price | 1 generator slot; no longer sold | unpublished (third-party: ~$250–600/target/month ?) | pay-as-you-go control plane; free tier ? | Free: 1,000 tool calls/month; Enterprise custom | free | free | credits; Pro ~$150/month ? | free |
| Hard limits | 30 s/request, ~5 min/run (instructions) | ? | 60-char names | 30 s, 1 MiB, non-JSON bodies skipped | ~6k-token result cap | 64-char names | 150 req/min/IP | 30 s default client timeout |
| Runtime dependency on vendor | yes, by default (sandbox, docs API, instructions) — now broken | none ? | total | hosted: total; zip: none | n/a | none | total | none |
| Leaving needs | new generator honouring tool names, flags, env, headers, MCPB keys | port `x-speakeasy-mcp` + `start` flags; AGPL caveat | export spec + overlays, rebuild curation and OAuth, new URL | port `generation` keys + custom tools/hooks; new URL | n/a | nothing | rebuild everything; new URL | nothing |

## Findings that shape stainlex's design

1. **A vendor dependency in the defaults stranded users.** Stainless generated servers whose default
   execution mode and docs search called `api.stainless.com`. That service now returns 522, so every
   unflagged server fails ([Stainless](mcp-stainless.md)). This confirms F31's local-only rule, and P8.
2. **Code mode won at the two biggest API owners in the set.** Stainless moved to code mode only on
   2025-12-18. Cloudflare defaults to code mode for 2,500 endpoints and keeps a per-endpoint switch.
   Speakeasy's standalone generator and Fern still ship one tool per operation. They fight context size with
   meta-tools, toolsets, merged tools and schema trimming.
3. **The hosted URL is the competitors' convenience edge, and their lock-in.** Fern and Scalar reach a working
   remote server in about four steps. In each case the client config points at a vendor domain.
4. **Output licence is now a real differentiator.** Speakeasy's generator refuses to run until the user elects
   AGPL or a commercial token for the output.
5. **Small runtime details decide whether a migration breaks clients.** End-user configs embed the package
   name, the tool names, the flags, the `MCP_SERVER_*` environment names, the auth header names and the MCPB
   `user_config` keys.

## What stainlex should do simpler or better

**These are recommendations from this research, not decisions.** They need the design stage and the user's
sign-off. Any names below are suggestions, per the suggest-and-confirm rule.

1. **Make an existing Stainless MCP user's client configs keep working unchanged** (P1, P12):
   - Generate the same package name and tool names (`execute`, `search_docs`) with the same input schemas.
   - Keep the same flags, the `MCP_SERVER_` environment prefix, the auth headers (`Authorization` plus the
     per-scheme `x-<api>-*` headers) and the MCPB `user_config` keys.
   - Accept `--code-execution-mode=stainless-sandbox` and `--docs-search-mode=stainless-api` as aliases for
     `local`. Print one line saying so, rather than failing.
   - Accept the code tool's `intent` argument but send it nowhere (P8).
   - Rationale: this is the single biggest switching cost found.
2. **Keep turning it on at one key, and add no new required keys.** `options.mcp_server: true` should produce
   npm, MCPB, Docker and the README snippets with defaults that work offline. Fern needs three lines plus a
   cloud account; Speakeasy needs a licence election.
3. **Code mode by default, plus an opt-in per-endpoint mode at runtime.** Follow Cloudflare's pattern: a flag
   or query option (name to be confirmed, for example `--tools=endpoints`), not a config key.
   - It serves clients that already run their own code mode.
   - It gives `resources.*.mcp` / `methods.*.mcp` (`tool_name`, `description`, `tags`) a real meaning again,
     which settles F31's open item without inventing keys.
   - Endpoint-mode tool names should be capped at 64 characters with a stable hash suffix (openapi-mcp-generator,
     Speakeasy hosted).
4. **Close Stainless's sharp edges without adding concepts:**
   - **Cap result size** and keep the JSON valid when truncating, marking each cut (Cloudflare). Allow an
     explicit opt-out.
   - **Fail closed on missing credentials**, with an error that names the environment variable or header to
     set (Fern, openapi-mcp-generator; P6).
   - **Deno:** resolve it from the npm optional dependency, `PATH` or `DENO_PATH`. If none is found, say how to
     install it (Mux's later README shows the same approach).
   - **State the limits** (per-request timeout, total run time) in the generated instructions, as Stainless's
     fallback text did.
5. **Secure HTTP defaults for public deployments.** Stainless's server honours caller-sent
   `x-stainless-mcp-client-envs` and `x-stainless-mcp-client-permissions` by default. Mux later added an
   opt-out. Options:
   - keep Stainless's default for P1 parity and document the risk in the README;
   - or default it off when the server holds its own credentials.

   Raise this as an open decision.
6. **Make remote hosting a documented three-step path, not a hosted service** (P8, P10):
   - `docker run` with `--transport=http`, or `wrangler deploy` for the Worker;
   - plus the OAuth protected-resource metadata already in F31.

   This is the honest answer to Fern's and Scalar's hosted URLs, and the server URL stays on the owner's
   domain.
7. **Offer registry metadata without a new required key.** Consider emitting an MCP Registry `server.json`
   (Speakeasy does) only when a reverse-DNS name can be derived, for example from the repo. Otherwise skip it
   with a notice. Ask before adding a key.
8. **Import competitors' tool metadata** (P12). In the migration work, map these onto `resources.*.methods.*.mcp`:
   - `x-speakeasy-mcp` (`name`, `description`, `scopes`, `disabled`);
   - `x-fern-mcp-name` / `x-fern-mcp-description`.

   Report anything unmapped, such as Fern's `mergedTools` and `customTools`, or Speakeasy's scopes as filters,
   as a diagnostic rather than dropping it silently (P1, P6).
9. **State the output licence plainly.** Stainlex's output exception (D128) means the generated MCP server
   carries no AGPL obligation and needs no token. Say so in the generated README. Of the competitors here, only
   Speakeasy asks users to make this election, and stainlex can remove the step.
