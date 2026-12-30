---
title: MCP server generation — Speakeasy (competitor research)
sources:
  - https://www.speakeasy.com/docs/standalone-mcp/build-server
  - https://www.speakeasy.com/docs/standalone-mcp/customize-tools
  - https://www.speakeasy.com/docs/standalone-mcp/cloudflare-deployment
  - https://www.speakeasy.com/docs/standalone-mcp/setting-up-oauth
  - https://www.speakeasy.com/docs/speakeasy-reference/generation/mcp-server-config
  - https://www.speakeasy.com/docs/speakeasy-reference/generation/ts-config
  - https://www.speakeasy.com/docs/ai-control-plane/mcp-gateway/building-servers
  - https://www.speakeasy.com/product/hosted-mcp-server
  - https://www.speakeasy.com/pricing
  - https://www.speakeasy.com/llms.txt
  - https://www.speakeasy.com/blog/release-gram-beta
  - https://github.com/speakeasy-api/openapi-generation/tree/92e4527d88ba2873835d25cba76c5a3a9650f6ba/templates/templates/mcp-typescript
  - https://github.com/speakeasy-api/gram
  - https://ai.info/tools/speakeasy-sdk-generation
  - https://toolquestor.com/tool/speakeasy
retrieved: 2026-12-24
---

# MCP server generation — Speakeasy

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page is competitor research for phase 3 ([P11 and P12](../01-principles/principles.md)):
how Speakeasy generates and hosts MCP servers from an OpenAPI document. It covers the self-run generator
target and the hosted product that grew out of Gram. Compared in [the matrix](mcp-comparison.md). The owning
stainlex feature is [F31](../02-spec/f31-mcp-server.md).

All URLs were retrieved on 2026-12-24 and are paraphrased, not quoted. Docs pages were read as Markdown by
adding `.md` to the URL, which the site offers.

| Key | URL |
|---|---|
| [BUILD] | https://www.speakeasy.com/docs/standalone-mcp/build-server |
| [TOOLS] | https://www.speakeasy.com/docs/standalone-mcp/customize-tools |
| [CF] | https://www.speakeasy.com/docs/standalone-mcp/cloudflare-deployment |
| [OAUTH] | https://www.speakeasy.com/docs/standalone-mcp/setting-up-oauth |
| [CFG] | https://www.speakeasy.com/docs/speakeasy-reference/generation/mcp-server-config |
| [TSCFG] | https://www.speakeasy.com/docs/speakeasy-reference/generation/ts-config |
| [HOSTDOC] | https://www.speakeasy.com/docs/ai-control-plane/mcp-gateway/building-servers |
| [HOST] | https://www.speakeasy.com/product/hosted-mcp-server |
| [PRICE] | https://www.speakeasy.com/pricing |
| [LLMS] | https://www.speakeasy.com/llms.txt |
| [GEN] | `speakeasy-api/openapi-generation` at `92e4527d88ba2873835d25cba76c5a3a9650f6ba`, `templates/templates/mcp-typescript/` |
| [GRAM] | https://github.com/speakeasy-api/gram |

## Positioning in late 2026

- Speakeasy now describes itself as an "AI control plane" built around an enterprise MCP gateway. The gateway
  offers a registry of approved servers, identity-based access, and inspection and audit of every tool call
  [LLMS].
- **Hosted MCP servers** are the product aimed at API companies. Speakeasy generates the server from an
  OpenAPI document, runs it on its serverless platform, and handles OAuth and logging [HOST].
- **Gram** launched in September 2025 (https://www.speakeasy.com/blog/release-gram-beta). Its repo is now
  described as the open-source core of the control plane, under AGPL-3.0 [GRAM].
- **The self-run generator target** is `mcp-typescript`. The `enableMCPServer` flag on the TypeScript SDK
  target is deprecated in its favour [TSCFG].

## Product 1 — standalone generator (`mcp-typescript`)

### What it generates

A TypeScript MCP server in its own directory or repo, not inside an SDK [BUILD]. Template files at [GEN]:
- `src/mcp-server/`: server, tools, resources, prompts, CLI;
- `mcp-server/cli/start` and `mcp-server/cli/serve`: the two commands;
- `scopes.ts`;
- `manifest.json` (MCPB);
- `server.json` (MCP Registry entry);
- `wrangler.toml` and `src/cloudflare-worker/`;
- `gram.config.ts`;
- `hooks/`, for client-credentials, OAuth2-password and registration hooks;
- generated tests.

The full file tree on the docs page did not survive extraction [BUILD]. The layout above comes from the
template source.

### Setup steps, config files and keys

1. Install the CLI with `brew install speakeasy-api/tap/speakeasy` or the install script [BUILD].
2. Run `speakeasy quickstart --mcp`. It asks whether to add Cloudflare Worker deployment [BUILD].
3. Config lives in `.speakeasy/gen.yaml` under `mcp-typescript` [CFG][CF]. Keys:

| Key | Default | Meaning | Source |
|---|---|---|---|
| `packageName` | `mcp` | npm package name (required) | [GEN] `config.ts` |
| `validateResponse` | `false` | Check responses against generated Zod schemas | [CFG] |
| `mcpbManifestOverlay.icon` / `.displayName` / `.description` / `.version` | — | Override the MCPB manifest | [CFG] |
| `dxtManifestOverlay` | — | Deprecated alias of the above | [GEN] |
| `cloudflareEnabled`, `cloudflareURL` | `false`, — | Emit Worker config and its public URL | [CF] |
| `gramEnabled` | `false` | Emit Gram deployment support | [GEN] |
| `envVarPrefix` | — | Prefix for credential and global-parameter environment variables | [GEN] |
| `mcpName` | — | Reverse-DNS name, needed to publish to the MCP Registry | [GEN] |
| `responseFormat`, `maxMethodParams`, `evalProvider` (`anthropic` or `openai`), `additionalDependencies`, `author`, `version` | various | Response envelope, flattening threshold, an `eval` subcommand, package metadata | [GEN] |

Only `validateResponse` and `mcpbManifestOverlay` appear on the docs reference page [CFG]. The rest come
from template source and are not documented.

4. **Per-operation OpenAPI extension `x-speakeasy-mcp`** [TOOLS]:
   - `disabled` and `name`. The default name is built from the tag and `operationId`, for example
     `products_create-product`.
   - `title`, `description` and `scopes`.
   - The four MCP annotations, with their defaults: `readOnlyHint` false, `destructiveHint` true,
     `idempotentHint` false, `openWorldHint` true.

   An OpenAPI Overlay can apply these in bulk. The docs show adding `read` to every GET and `write` to every
   mutating method [TOOLS].

### Tool design

- **One tool per operation** by default. The input schema comes from the parameters and the body [BUILD].
- **Runtime filters** on `start`:
  - `--scope`, repeatable;
  - `--tool`, repeatable;
  - `--tool-annotations`, which filters by readOnly, destructive, idempotent and openWorld ([GEN]
    `cli/start/command.ts.stmpl`).
- **Dynamic mode.** `--mode dynamic` replaces the tools with meta-tools:
  - `list_tools`, which takes search terms;
  - a describe tool;
  - `execute_tool`;
  - `list_scopes`, only when scopes exist [BUILD].

  The docs call the describe tool `describe_tool`. The template registers `describe_tool_input` ([GEN]
  `src/mcp-server/tools.ts.stmpl`). The docs and code disagree.
- **No code-execution tool** in the standalone generator (no such template at [GEN]). Code mode exists only
  in the hosted product [HOST].
- **Extras.** Custom resources and prompts can be added in code (the next-steps links in [BUILD]).

### Auth

- **Local servers.** Credentials come from environment variables, for example `API_TOKEN` [BUILD], or from
  generated per-scheme flags on `start` ([GEN]).
- **`serve` command.** It takes `--disable-static-auth`, so credentials come only from request headers ([GEN]
  `cli/serve/command.ts.stmpl`).
- **Hooks.** Templates exist for the OAuth2 client-credentials and password flows ([GEN] `hooks/`).
- **OAuth for remote use** has four modes [OAUTH]:
  - authorization code with DCR, when the provider supports it;
  - authorization code through Speakeasy's OAuth proxy, which the Speakeasy team sets up on request;
  - client credentials from `CLIENT_ID` / `CLIENT_SECRET`;
  - a pre-obtained `ACCESS_TOKEN`.

### Transports

- **`start`** takes `--transport` = `stdio` (default) or `sse`, with `--port` defaulting to `2718` ([GEN]
  `cli/start/command.ts.stmpl`).
- **`serve`** listens for Streamable HTTP on port `2718` ([GEN] `cli/serve/command.ts.stmpl`).
- **Cloudflare Worker** is a third deployment shape [CF].
- The docs pages read here do not name the transports at all [BUILD].

### Packaging and distribution

- **npm.** Clients run `npx <pkg>@latest start` [BUILD].
- **MCPB.** Generated on every build [BUILD].
- **Cloudflare Workers.** Set `cloudflareEnabled`, regenerate, then deploy with Wrangler [CF].
- **MCP Registry.** A `server.json` template exists, driven by `mcpName` ([GEN]).
- **Docker.** Not mentioned on the pages read (UNCONFIRMED).
- [BUILD] says most customers ship npm, Worker and MCPB together.

### Least-brain-work teardown

1. Install the Speakeasy CLI and create a Speakeasy account (UNCONFIRMED whether an account is needed for
   local generation).
2. Run `speakeasy quickstart --mcp` and answer the Cloudflare prompt.
3. Choose a licence for the generated output (see [Licence and pricing](#licence-and-pricing)).
4. Publish to npm yourself.
5. End users add `command`/`args` with `start` and one environment variable per credential.
6. Concepts to learn before the first server:
   - nothing beyond the above for a small API;
   - for a large API: scopes, overlays, `x-speakeasy-mcp`, and dynamic mode.

## Product 2 — hosted MCP servers (formerly Gram)

### Setup

In the dashboard, go to **MCP Gateway > MCP**, choose **Add new**, then pick **From your API** to upload
OpenAPI or **Write custom code** for TypeScript functions. You can also push from CLI or CI [HOSTDOC].

The hosted path has seven steps [HOSTDOC]:
1. add a source;
2. deploy;
3. curate tools;
4. filter by tags;
5. secure with OAuth;
6. test in the playground;
7. distribute through an install page or plugins.

### Generation rules (hosted) [HOSTDOC]

- **Methods.** GET, POST, PUT, DELETE, HEAD and PATCH become tools. OPTIONS and TRACE do not.
- **Skipped or rejected.**
  - Deprecated operations are skipped, and the log records why.
  - An operation that declares its own `servers` array is rejected. The server URL must be set at document
    level.
- **Names.** The document slug plus the snake-case `operationId`, cut to 60 characters with an 8-character
  hash. Names set with `x-gram` or `x-speakeasy-mcp` are not cut.
- **Annotations** are inferred from the method:
  - GET and HEAD are read-only;
  - DELETE is destructive;
  - every operation is open-world.
- **Tags** pass through and drive tag filtering.
- **Credentials.** Security schemes and the default server URL become environment-variable names, which an
  "environment" fills in server-side.
- **Deployments** are immutable. Every change makes a new one. A tool's identity is a URN of source slug and
  tool name, so renaming an `operationId` breaks curation that pointed at the old URN.
- **Function tools** default to destructive and not read-only, the opposite of OpenAPI tools.

### What the hosted path adds [HOSTDOC][HOST]

- Arguments are validated against JSON Schema.
- Credentials are injected server-side, so the client never holds the key.
- Per-tool renames and "requires confirmation" marks.
- Response filters.
- Safe retries.
- Per-call logs with customer identity, streamable over OpenTelemetry.
- Custom domains.
- Code mode, in which the agent writes a short program and runs it in a sandbox.

### Auth (hosted)

- Use your own IdP (for example Auth0) or Speakeasy as the authorisation server. The platform handles client
  registration for every client.
- Enterprise Managed Authorization and verified clients are available.
- API keys or bearer tokens are also accepted [HOST].

### Transport (hosted)

Served at a URL [HOST]. The transport is presumably Streamable HTTP, but none of the pages read names it
(UNCONFIRMED).

## Hosting and lock-in

- **Standalone.** The code is yours and runs anywhere Node or Workers runs. There are no runtime calls to
  Speakeasy in the generated server (UNCONFIRMED, from the template list only).
- **Hosted.**
  - Lock-in is high. Tools, curation, OAuth and logs live in Speakeasy's control plane.
  - Clients connect to a Speakeasy URL unless you set up a custom domain [HOST].
  - Gram's core is AGPL-3.0, so self-hosting it is possible in principle [GRAM]. How practical that is was not
    assessed (UNCONFIRMED).

## Licence and pricing

- **Licence.**
  - The generator repo is AGPL-3.0, and MCP TypeScript is one of its listed outputs (README at [GEN]).
  - Generated output carries the licence the caller elects: AGPL-3.0-only, or commercial with a licence token.
    The generator refuses to run until one is chosen (README at [GEN]).
  - For `mcp-typescript` users, this is the main lock-in and compliance cost.
- **Pricing page** [PRICE]: it now shows only control-plane pricing.
  - Pay-as-you-go with no platform fee.
  - $0.35 per million tokens of agent session storage.
  - $0.99 per million tokens of risk scanning.
  - $20 per GiB of MCP gateway egress.
  - Enterprise is priced per contract.
- **SDK and MCP generator prices** are no longer published by Speakeasy. Third-party listings quote a free
  tier of one target with 50 operations, and about $250 to $600 a month per target
  (https://toolquestor.com/tool/speakeasy, https://ai.info/tools/speakeasy-sdk-generation). All UNCONFIRMED.
- **Hosted landing page.** "Deploy for free" [HOST]. Free-tier limits were not found on any first-party page
  (UNCONFIRMED). The Gram beta launch offered 1,000 free tool calls
  (https://www.speakeasy.com/blog/release-gram-beta).

## Limits

- The standalone server is TypeScript only, and it needs a separate repo from any SDK.
- The standalone target has no code-mode tool. Dynamic mode is the only answer to context size.
- Hosted naming truncates at 60 characters, and identity breaks on `operationId` renames [HOSTDOC].
- Hosted servers reject per-operation `servers` [HOSTDOC].
- The docs and template disagree on the dynamic-mode tool name ([BUILD] versus [GEN]).
- The output licence must be elected, as AGPL or a commercial token.

## What migrating away needs

- **From standalone.**
  - Keep the generated repo. With an AGPL election, any changes you distribute stay under AGPL.
  - To keep generating elsewhere, a new generator must read `x-speakeasy-mcp` (name, title, scopes,
    annotations, disabled) and support the `start` flags (`--scope`, `--tool`, `--mode dynamic`,
    `--transport`) and the `API_TOKEN`-style environment names, so client configs keep working.
  - `gen.yaml` keys have no Stainless equivalent.
- **From hosted.**
  - Export the OpenAPI document plus any `x-speakeasy-mcp` or `x-gram` overlays.
  - Rebuild the curation, meaning per-tool renames and tags, by hand.
  - Move OAuth to your own authorisation server.
  - Re-point clients to a new URL. A custom domain on Speakeasy makes this transparent.
  - TypeScript function tools must be ported.
