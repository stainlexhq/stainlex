---
title: MCP server generation — Fern (competitor research)
sources:
  - https://buildwithfern.com/mcp
  - https://buildwithfern.com/learn/mcp-generator/get-started/quickstart
  - https://buildwithfern.com/learn/mcp-generator/get-started/configure
  - https://buildwithfern.com/learn/mcp-generator/get-started/manage
  - https://buildwithfern.com/learn/mcp-generator/get-started/authentication
  - https://buildwithfern.com/post/mcp-generator
  - https://buildwithfern.com/pricing
  - https://buildwithfern.com/learn/docs/ai-features/mcp-server
  - https://buildwithfern.com/llms.txt
  - https://github.com/fern-api/fern
retrieved: 2026-12-24
---

# MCP server generation — Fern

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page is competitor research for phase 3 ([P11 and P12](../01-principles/principles.md)):
Fern's **MCP Generator**, which turns an OpenAPI spec into a hosted or downloadable MCP server. Compared in
[the matrix](mcp-comparison.md). The owning stainlex feature is [F31](../02-spec/f31-mcp-server.md).

All URLs were retrieved on 2026-12-24 and are paraphrased, not quoted. Pages were read as Markdown through
the `.md` suffix the site offers.

| Key | URL |
|---|---|
| [LAND] | https://buildwithfern.com/mcp |
| [QS] | https://buildwithfern.com/learn/mcp-generator/get-started/quickstart |
| [CONF] | https://buildwithfern.com/learn/mcp-generator/get-started/configure |
| [MAN] | https://buildwithfern.com/learn/mcp-generator/get-started/manage |
| [AUTH] | https://buildwithfern.com/learn/mcp-generator/get-started/authentication |
| [POST] | https://buildwithfern.com/post/mcp-generator |
| [PRICE] | https://buildwithfern.com/pricing (MCP tab) |
| [DOCSMCP] | https://buildwithfern.com/learn/docs/ai-features/mcp-server |

Fern has two other MCP products, which are out of scope here:
- **A docs MCP server.** Every docs site with Ask Fern enabled gets one at `/_mcp/server`, and each message
  costs AI credits [DOCSMCP].
- **An MCP server for Fern itself**, used by coding agents (listed in https://buildwithfern.com/llms.txt).

## What it generates

- **One tool per supported operation.** The input schema comes from the parameters and the request body [QS].
- **Two delivery modes** [QS]:
  - `hosted`: Fern builds the server in its cloud and serves it at `https://<org>.fernmcp.dev/<slug>`, or on
    a custom domain.
  - `zip`: `fern generate` downloads `fern/generated/mcp.zip`. Inside is a ready `index.mjs`, which serves
    `http://localhost:8787/mcp`, plus a `project/` folder of generated TypeScript. That project's README
    covers building it and running it over stdio.
- **The launch announcement** dates general availability to late 2026 [POST]. Fern's own Petstore test
  produced 18 tools in under a minute; the binary upload was skipped [POST].

## Setup steps, config files and keys

1. Install the Fern CLI, version 5.230.1 or later, with `npm i -g fern-api`, then run `fern login`. CI uses
   `FERN_TOKEN` instead [QS].
2. Run `fern init --openapi <url> --org <org>`. This writes `fern/sdk-config.yml` [QS].
3. Add a target:

   ```yaml
   targets:
     - language: mcp
       output: { delivery: hosted, slug: petstore }
   ```

   The `slug` is 1 to 30 characters of lowercase letters, digits and single hyphens [QS].
4. Run `fern generate`. It prints the URL and the dashboard link. Re-running with the same slug updates the
   server in place, and a failed deploy keeps the old version serving [QS].
5. For a relative `servers` URL in a local spec, set `api.baseUrl` [QS].

Keys under the target's `generation` block [CONF]:

| Key | Meaning |
|---|---|
| `serverName`, `serverDescription` | Default to `sdkName`, with `sdk` replaced by `mcp`, and the spec's `info.description` |
| `tools.include` / `tools.exclude` | Match by tool name, `operationId`, `tag:<name>` or a `*` wildcard. An entry that matches nothing fails generation |
| `excludeAvailability: [DEPRECATED]` | Drop deprecated operations |
| `toolsets.<name>.include/exclude` | Named subsets, each served at its own URL |
| `mergedTools.<name>` with `dispatchOn`, `include`, `description` | Several operations become one tool, routed by an argument |
| `customTools.<name>.path` | A TypeScript tool module under `fern/custom/` |
| `hooks.path` | Hook module: `beforeRequest`, `afterResponse`, `onError`, `transformResult` |
| `appendInstructions` / `instructions` | Add to, or replace, the generated server instructions |
| `egress.policy` (`open` or `allowlist`), `egress.allowedUpstreams` | Limit outbound hosts |
| `api.auth.schemes[]` (top level) | Accept only a subset of the spec's security schemes |

OpenAPI extensions [CONF]:
- `x-fern-mcp-name`: 1 to 64 characters of letters, digits, `_` and `-`.
- `x-fern-mcp-description`.
- `x-fern-mcp-dispatch-value`, for members of a merged tool.

Helper CLI commands: `fern sdk add-tool` and `fern sdk add-hook` [CONF].

## Tool design

**Names.** The snake-cased `operationId`. Collisions are resolved by adding the service, then path segments,
then the method, and a number only as a last resort [CONF].

**Descriptions** are capped at 512 characters [CONF].

**Large schemas** [POST]:
- An input schema over 16 KB is listed in trimmed form.
- The full schema stays readable as a resource in 8 KB pages.
- Fern's example: Stripe's spec has about 1.5 MB of resolved input schemas.

**Toolsets.** Fern creates one automatically for each tag or service that has at least two tools. GitHub's
1,281 operations become 46 toolsets; the issues toolset alone has 66 tools [POST][CONF].

**Merged tools** reduce the tool count for APIs with many similar operations [CONF].

**Generated instructions** describe the auth headers to send and the `openapi://` resource URIs for docs and
full schemas [CONF].

**Skipped operations.** No code-execution or "code mode" tool exists. These are skipped with a warning
[CONF]:
- operations with a non-JSON request body;
- operations with unsupported query-parameter styles.

## Auth

Two modes, chosen per server in the dashboard. Changing the mode needs no regeneration [AUTH].

1. **Headers (the default).**
   - The agent sends the API's own credential as a header, and the server forwards it [CONF].
   - API-key schemes are read from the named header, even when the API wants the key in a query parameter or
     cookie.
   - OAuth schemes expect a token the agent already holds.
   - A missing credential produces an error that names the header to send.
2. **OAuth sign-in.** The server acts as an OAuth protected resource [AUTH]:
   - a 401 with `resource_metadata`;
   - client registration by DCR, CIMD or a pre-registered client ID;
   - token checks: a JWT signed RS256, PS256 or ES256 and verified against JWKS; `iss`, `aud` and `exp`
     checked; optional required scopes.
   - **Token exchange** can mint a separate token for the upstream API [AUTH].
   - Step-by-step setup is given for Auth0 and Keycloak [AUTH].

**Network safety** [CONF]:
- Credentials go only to the API origin.
- Private and internal addresses are blocked.
- `context.fetch` does not follow redirects.

## Transports

- **Hosted servers:** Streamable HTTP at the server URL, with toolsets as sub-paths [QS][CONF].
- **Zip download:**
  - HTTP on port 8787, which accepts connections on all network interfaces;
  - stdio through `project/` [QS].

## Packaging and distribution

- **Hosted URL.** The dashboard's Connect button builds snippets for Claude Code, Cursor, VS Code, raw JSON
  and a plain URL [MAN].
- **Custom domain.** Set up with a CNAME to `connect.fernmcp.dev` plus two TXT records [MAN].
- **Zip.** You get the files. The pages read mention no npm package, MCPB bundle or Docker image (UNCONFIRMED
  that none exists).

## Least-brain-work teardown

1. Get a Fern account, install the CLI and log in.
2. Run `fern init --openapi`.
3. Add three lines to `sdk-config.yml`: `language: mcp`, `delivery: hosted` and `slug`.
4. Run `fern generate`.
5. Paste one `claude mcp add --transport http <url> --header ...` command [QS].
6. Concepts to learn: Fern's `sdk-config.yml` and the hosted slug. Toolsets and merged tools are optional
   extras. **This is the shortest path to a working remote server among the three main competitors.**
7. The company network must allow `*.fernmcp.dev` [QS].

## Hosting, lock-in, licence and pricing

- **Hosting.** Fern runs the servers by default:
  - zero data retention, with analytics as metadata only;
  - rollback, pause and delete from the dashboard [POST][MAN].
- **Lock-in.**
  - Generation always runs on Fern's build service. Custom tool and hook modules are uploaded there too, and
    `--local` does not apply to hosted targets [QS][CONF].
  - The zip removes the runtime lock-in, but not the generation lock-in.
- **Licence.** The Fern CLI repo is Apache-2.0 (https://github.com/fern-api/fern). Neither the MCP generator's
  source nor the generated zip's licence was found (UNCONFIRMED).
- **Pricing** [PRICE][MAN]:
  - **Free:** 1,000 tool calls a month per organisation, up to 100 hosted servers, custom domains, OAuth
    sign-in.
  - **Enterprise:** custom.
  - Only `tools/call` counts. Listing, pings, unknown tools and invalid arguments are free.
  - At the limit, tool calls pause until the first of the next month (UTC) and return a limit message.

## Limits

- Each call has a 30-second timeout and a 1 MiB response cap [CONF].
- Path parameters of `.` or `..` are refused, and so are cookie values with control characters [CONF].
- Non-JSON request bodies are skipped [CONF].
- There is no code mode.
- The local zip server accepts connections on all network interfaces, so it is unsafe on a shared network [QS].
- Generation needs a Fern account and Fern's cloud.

## What migrating away needs

1. Keep the OpenAPI spec and its overlays (`x-fern-mcp-*`).
2. Map the `generation` keys: `tools`, `toolsets`, `mergedTools`, `customTools`, `hooks`, `instructions`,
   `egress`.
3. Port the custom tools and hooks. They import types from `@fern-api/mcp-tooling`, but the generated server
   has no runtime dependency on that package [CONF].
4. Re-host behind a new URL, or move the custom domain's CNAME. Clients that use the `fernmcp.dev` URL must
   re-configure.
5. Recreate the OAuth sign-in settings on your own server: issuer, scopes, audience.
