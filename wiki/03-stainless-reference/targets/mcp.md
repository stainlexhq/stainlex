---
title: MCP server (Stainless reference)
sources:
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/mcp/
  - https://www.stainless.com/docs/mcp/permissions/
  - https://www.stainless.com/docs/mcp/remote/
  - https://www.stainless.com/docs/mcp/oauth/
  - https://www.stainless.com/docs/mcp/docker/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/reference/diagnostics/
retrieved: 2026-10-28
---

# MCP server — `targets.typescript.options.mcp_server`

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records how Stainless generated a **Model Context Protocol
(MCP) server** from an API.

The MCP server is **not a target of its own**. It is an option of the TypeScript target, generated as a
subpackage of the TypeScript SDK. The owning stainlex feature is [F31](../../02-spec/f31-mcp-server.md).

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [MCP] | https://www.stainless.com/docs/mcp/ |
| [PERM] | https://www.stainless.com/docs/mcp/permissions/ |
| [REM] | https://www.stainless.com/docs/mcp/remote/ |
| [OA] | https://www.stainless.com/docs/mcp/oauth/ |
| [DK] | https://www.stainless.com/docs/mcp/docker/ |
| [R] | https://www.stainless.com/docs/reference/config/ (sections `targets.typescript.options.mcp_server`, `resources.*.mcp`, `resources.*.methods.*.mcp`) |
| [SCH] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (config JSON schema, Wayback capture of 2026-05-17; the live URL returns HTTP 522), retrieved 2026-10-28 |
| [D] | https://www.stainless.com/docs/reference/diagnostics/ |

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

---

## Maturity

- The docs label MCP server generation **experimental** [MCP].
- **Two hosted pieces are deprecated:**
  - Stainless-hosted remote servers at `<project>.stlmcp.com`, which were a paid feature [REM];
  - the Stainless-hosted code-execution sandbox (`--code-execution-mode=stainless-sandbox`). Once it is
    retired the code tool can return `410 Gone`, and users should switch to local execution [MCP].
- **History.** Earlier generations exposed one tool per endpoint, with a per-tool `jq_filter`
  (raw 02, July 2025). The current docs describe only the two-tool design below. The exact switch date
  is **UNCONFIRMED**.

## Requirements

- **A TypeScript target.** The server lives at `packages/mcp-server` in the TypeScript SDK repo [MCP].
- **Deno** for local code execution, either installed on the host or added as an npm dependency. Without
  it, the code tool returns an error [MCP].
- **Node and npx** to run the published package (**UNCONFIRMED** minimum Node version).

## What is generated and its shape

**Two tools, not one per endpoint** [MCP]
- **Code execution tool.**
  - The model submits TypeScript that runs against the generated SDK, and the tool returns whatever that
    code returns or prints.
  - `--code-execution-mode=local` runs the code in a Deno subprocess.
  - The subprocess may read the server's install directory and environment variables, and may reach the
    API host. It may not write files, spawn processes or reach other hosts.
- **Docs search tool.**
  - It looks up SDK usage documentation.
  - The documentation is LLM-oriented Markdown, served by a public Stainless API built from the latest
    spec and config.
  - That API is on by default and can be switched off in Studio.
  - `enable_docs_tool` requires that API [MCP][R].
- **Disabling both tools** is an error: `MCP/NoToolsEnabled` [D].

**Code-execution permissions** [PERM]
- **Three settings**, under `code_exec_permissions` in config or as flags on the server:
  - `allow_http_gets` / `--allow-http-gets`
  - `allowed_methods` / `--allowed-methods`: regex list
  - `blocked_methods` / `--blocked-methods`: regex list
- **Resolution:**
  - Patterns match dotted SDK method names, such as `users.messages.list`.
  - The allowed set is the `allowed_methods` matches, plus every GET method when `allow_http_gets` is
    true; `blocked_methods` matches are then removed.
  - If neither allow setting is given, everything not blocked is allowed.
  - Flags override config values.
- **Not a security boundary.** Enforcement is static analysis of the submitted code, so it can be
  bypassed by obfuscation. Stainless says real protection must come from scoped API credentials.

**Tool selection metadata** [R]
- `mcp` on a resource or method turns tool generation on or off.
- `tags` let end users filter which resources and endpoints are included.
- On a method, `tool_name` and `description` override the defaults.
- These keys date from the one-tool-per-endpoint design. How they apply under the two-tool design is
  **UNCONFIRMED**.

**Transports** [REM]
- **stdio** (local) is the default.
- `--transport=http --port=<n>` serves Streamable HTTP for remote use.
- Stainless suggests MCP Inspector for testing, and `mcp-remote` for stdio-only clients.

**Authentication** [REM][OA]
- **Header-based auth:** the same scheme the TypeScript SDK uses, for example Bearer or Basic.
- **Public servers:** the server can hold an API key in its environment.
- **OAuth-capable APIs:** set `oauth_resource_metadata.authorization_servers` (plus optional
  `scopes_supported`) so clients are redirected to the authorisation server. Deploying anywhere requires
  dynamic client registration.
- **Pre-registered OAuth apps** (Google-style, with no dynamic registration):
  - Set an `oauth_authorization_flow` block with `token_url`, `authorization_url` and `scopes` [OA].
  - Run the server with `--oauth-client-id` and `--oauth-client-secret`.
  - The server then runs the whole authorisation-code flow and refreshes the token.

**Cloudflare Worker** [REM]
- `generate_cloudflare_worker: true` emits `packages/mcp-server/cloudflare-worker`. This is a Worker that
  acts as its own OAuth server: it collects API keys on a consent screen and issues the MCP client a
  token for that server.
- The consent screen is configured through a generated `ServerConfig` with `clientProperties` of type
  `string`, `number`, `password` or `select`.
- The Worker cannot run local code execution. Remote servers that need the code tool should use the
  Docker image instead.

**Distribution** [MCP][DK]
- **npm:** published with the same version as the SDK, as `<npm-package>-mcp` by default, and run with
  `npx`.
- **MCPB bundle:** attached to every GitHub release for one-click install.
- **Deeplinks:** install buttons in the README for Cursor, VS Code and Claude Code.
- **Docker image:**
  - Set `mcp_server.publish.docker`.
  - Generated files: `Dockerfile`, `.dockerignore`, `bin/docker-tags` and a workflow.
  - Tags: the exact version, `latest` for stable releases, and pre-release tags.
  - Docker Hub is the default registry; `registry` overrides it, for example `ghcr.io`.

**Instructions**
- `instructions` is text sent to the client when the MCP session initialises. By default none is
  sent [R].

**Header**
- The server adds an `X-Stainless-MCP` header to requests (raw 02; **UNCONFIRMED** against current docs).

## Editions

The MCP server uses the **TypeScript editions** (`typescript.2025-10-08`, `typescript.2025-10-10`). It has
no edition line of its own [MCP]. See [TypeScript](typescript.md) and [editions](../editions.md).

## Config keys

Keys are documented in [R] unless noted. `code_exec_permissions.*` and `oauth_authorization_flow.*`
appear only in [PERM] and [OA], not in [R]'s schema.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.typescript.options.mcp_server` | boolean \| object | off | Generate the MCP server under `packages/mcp-server` |
| `targets.typescript.options.mcp_server.package_name` | string | `<typescript-package>-mcp` | npm name of the server package |
| `targets.typescript.options.mcp_server.enable_code_tool` | boolean | `true` [SCH] | Generate the code-execution tool |
| `targets.typescript.options.mcp_server.enable_docs_tool` | boolean | `true` [SCH] | Generate the docs-search tool. Needs the docs search API exposed |
| `targets.typescript.options.mcp_server.generate_cloudflare_worker` | boolean | — | Emit a deployable Cloudflare Worker with its own OAuth server |
| `targets.typescript.options.mcp_server.instructions` | string | no instructions | Text sent to clients at initialisation |
| `targets.typescript.options.mcp_server.enable_get_agentic_help_tool` | boolean | — | **Deprecated**, schema-only [SCH]: the get-agentic-help tool was removed from generation |
| `targets.typescript.options.mcp_server.host.stainless` | boolean (required in object) | — | **Deprecated**, schema-only [SCH]: published to Stainless hosting; replaced by a dashboard toggle |
| `targets.typescript.options.mcp_server.oauth_resource_metadata.authorization_servers` | string[] (required in block) | — | Authorisation servers advertised to clients over Streamable HTTP |
| `targets.typescript.options.mcp_server.oauth_resource_metadata.scopes_supported` | string[] | — | Scopes advertised to clients |
| `targets.typescript.options.mcp_server.oauth_authorization_flow.token_url` | string | — | Token endpoint for pre-registered OAuth apps [OA] |
| `targets.typescript.options.mcp_server.oauth_authorization_flow.authorization_url` | string | — | Authorisation endpoint [OA] |
| `targets.typescript.options.mcp_server.oauth_authorization_flow.scopes` | string[] | — | Scopes requested [OA] |
| `targets.typescript.options.mcp_server.code_exec_permissions.allow_http_gets` | boolean | — | Allow every GET-backed method [PERM] |
| `targets.typescript.options.mcp_server.code_exec_permissions.allowed_methods` | string[] (regex) | all allowed | Methods to allow [PERM] |
| `targets.typescript.options.mcp_server.code_exec_permissions.blocked_methods` | string[] (regex) | — | Methods to block, applied after allows [PERM] |
| `targets.typescript.options.mcp_server.publish.docker` | false \| string \| object | — | Docker publishing. A string is the image name |
| `targets.typescript.options.mcp_server.publish.docker.image_name` | string (required in object) | — | Image name, e.g. `myorg/my-api-mcp` |
| `targets.typescript.options.mcp_server.publish.docker.registry` | string | `docker.io` [SCH] | Alternative registry |
| `targets.typescript.options.mcp_server.publish.docker.release_environment` | string | — | GitHub environment for the Docker publish workflow |
| `targets.typescript.options.mcp_server.publish.github.release_assets` | (string \| {name, path})[] | — | Extra files attached to GitHub Releases |
| `targets.typescript.options.mcp_server.publish.release.branch` | string | `main` [SCH] | release-please target branch |
| `targets.typescript.options.mcp_server.publish.release.prerelease` | boolean | `true` [SCH] | Mark GitHub Releases as pre-releases |
| `resources.*.mcp` | boolean \| object | — | Generate MCP tools for this resource |
| `resources.*.mcp.tags` | string[] | — | Tags end users can filter on |
| `resources.*.methods.*.mcp` | boolean \| object | — | Generate an MCP tool for this endpoint |
| `resources.*.methods.*.mcp.tags` | string[] | — | Filter tags for the endpoint |
| `resources.*.methods.*.mcp.tool_name` | string | derived | Override the tool name |
| `resources.*.methods.*.mcp.description` | string | the endpoint's description | Override the tool description |

**Runtime flags documented for the generated server** (these are not config keys) [MCP][PERM][REM][OA]:
- `--code-execution-mode=local|stainless-sandbox` (the second is deprecated)
- `--allow-http-gets`, `--allowed-methods`, `--blocked-methods`
- `--transport=http`, `--port`
- `--oauth-client-id`, `--oauth-client-secret`
- `--debug`, `--help`

## Registry and secrets

- **npm.** Published alongside the TypeScript SDK, so it uses the same npm credentials or OIDC setup. See
  [TypeScript](typescript.md) and [repo and release](../repo-and-release.md).
- **Docker** [DK]:
  - The repository **secret** `DOCKERHUB_TOKEN` holds a personal or organisation access token with
    read/write rights.
  - The repository **variable** `DOCKERHUB_USERNAME` holds the username or organisation name.
  - The image publishes when a release PR is merged, or when the workflow is run manually.
- **MCPB.** Attached to GitHub releases automatically [MCP].

## Stainlex owner

- Feature: [F31 — MCP server](../../02-spec/f31-mcp-server.md).
- It depends on the TypeScript target, [F21](../../02-spec/f21-typescript.md).
- Keys: [config reference — targets](../config-reference-targets.md) and
  [config reference — resources](../config-reference-resources.md).
- Stainlex does not host servers or sandboxes ([P8](../../01-principles/principles.md)). The
  `stainless-sandbox` mode and `*.stlmcp.com` hosting have no equivalent; local, Docker and Worker
  deployment cover those uses.

## Open items

- Defaults of `enable_code_tool` and `enable_docs_tool`: resolved, both `true` [SCH].
- How `resources.*.mcp` and `methods.*.mcp` (`tags`, `tool_name`, `description`) affect the two-tool
  design (**UNCONFIRMED**).
- `code_exec_permissions` and `oauth_authorization_flow` are missing from the published config schema;
  their exact types beyond the doc examples are **UNCONFIRMED**.
- The minimum Node and Deno versions (**UNCONFIRMED**).
- The date the docs-search API stopped being served after the wind-down. A stainlex equivalent must be
  served locally (**UNCONFIRMED**).
