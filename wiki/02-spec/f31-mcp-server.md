---
id: F31
title: MCP server
status: in-progress
area: target
phase: 3
depends_on: [F6, F20, F21, F34, F38, F39, F45]
stainless_keys: [targets.typescript.options.mcp_server, targets.typescript.options.mcp_server.package_name, targets.typescript.options.mcp_server.enable_code_tool, targets.typescript.options.mcp_server.enable_docs_tool, targets.typescript.options.mcp_server.generate_cloudflare_worker, targets.typescript.options.mcp_server.instructions, targets.typescript.options.mcp_server.oauth_resource_metadata, targets.typescript.options.mcp_server.oauth_resource_metadata.authorization_servers, targets.typescript.options.mcp_server.oauth_resource_metadata.scopes_supported, targets.typescript.options.mcp_server.code_exec_permissions, targets.typescript.options.mcp_server.code_exec_permissions.allow_http_gets, targets.typescript.options.mcp_server.code_exec_permissions.allowed_methods, targets.typescript.options.mcp_server.code_exec_permissions.blocked_methods, targets.typescript.options.mcp_server.oauth_authorization_flow, targets.typescript.options.mcp_server.oauth_authorization_flow.token_url, targets.typescript.options.mcp_server.oauth_authorization_flow.authorization_url, targets.typescript.options.mcp_server.oauth_authorization_flow.scopes, "resources.*.mcp", "resources.*.mcp.tags", "resources.*.methods.*.mcp", "resources.*.methods.*.mcp.tags", "resources.*.methods.*.mcp.tool_name", "resources.*.methods.*.mcp.description", targets.typescript.options.mcp_server.enable_get_agentic_help_tool, targets.typescript.options.mcp_server.host.stainless, targets.typescript.options.mcp_server.publish.github.release_assets, targets.typescript.options.mcp_server.publish.release.branch, targets.typescript.options.mcp_server.publish.release.prerelease, targets.node.options.mcp_server]
stainlex_keys: [targets.typescript.options.mcp_server.enable_all_resources]
---

# F31 — MCP server

**Area: target · Phase 3 · Stainless parity: full · Remote hosting free in stainlex (P10)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature generates a **Model Context Protocol server** that lets AI agents call the API
through the [TypeScript SDK](f21-typescript.md). It is an option of the TypeScript target, not a target
of its own: setting `targets.typescript.options.mcp_server` adds `packages/mcp-server`, published to npm
next to the SDK at the same version.

**Must do**
- **Package.** `packages/mcp-server` inside the TypeScript SDK repo; npm name from `package_name`
  (default `<sdk-package>-mcp`); versioned with the SDK; an MCPB bundle attached to each GitHub release;
  install deeplinks for common MCP clients in its README ([MCP docs](https://www.stainless.com/docs/mcp/)).
- **Two tools ("code mode").**
  - **Code tool** (`enable_code_tool`): the agent submits TypeScript that runs against the SDK.
  - **Docs tool** (`enable_docs_tool`): searches the SDK's documentation in LLM-friendly Markdown.
  - Disabling both is `MCP/NoToolsEnabled` (Error).
- **Code execution runs locally by default.** Stainless's generated server defaulted to a hosted
  sandbox at `api.stainless.com`, which its own docs now describe as deprecated and returning HTTP 410
  ([MCP docs](https://www.stainless.com/docs/mcp/),
  [stainless-api-typescript](https://github.com/stainless-api/stainless-api-typescript)). Stainlex has
  no hosted sandbox ([P8](../01-principles/principles.md)): the only execution mode is a local Deno
  subprocess with read access limited to the SDK's files, network access limited to the API host, and
  no write or subprocess permissions.
- **Docs search runs locally.** The docs index is built at generation time from the SDK's
  [SDKJSON](f45-docs-site.md) and shipped inside the package. No request leaves the machine except calls
  to the API itself.
- **Method permissions.** `code_exec_permissions.{allow_http_gets, allowed_methods, blocked_methods}`
  restrict which SDK methods submitted code may call. `allowed_methods` and `blocked_methods` are
  regular expressions over dotted method names (`users.messages.list`). The allowed set is the allowed
  methods plus GET methods if enabled, minus blocked ones; with neither allow option set, everything not
  blocked is allowed. Checks are static analysis of the submitted code and are **not a security
  boundary**; the generated README says so ([MCP permissions](https://www.stainless.com/docs/mcp/permissions/)).
  These keys appear only on that guide page, not in the config reference.
- **Instructions.** `instructions` is sent to the client at MCP initialisation.
- **Transports.** stdio by default; Streamable HTTP with `--transport=http --port <n>` (or a Unix
  socket). Over HTTP, the client authenticates with the same headers as the SDK, or the server holds a
  key from its environment ([MCP remote](https://www.stainless.com/docs/mcp/remote/)).
- **OAuth.** `oauth_resource_metadata.{authorization_servers, scopes_supported}` publishes OAuth
  protected-resource metadata over HTTP. `oauth_authorization_flow.{token_url, authorization_url,
  scopes}` supports providers without dynamic client registration; the server runs the code exchange
  and refreshes tokens ([MCP OAuth](https://www.stainless.com/docs/mcp/oauth/), a guide-only key). Where
  Stainless stored those tokens is **UNCONFIRMED**; stainlex stores them only in memory unless the
  operator configures a store.
- **Docker.** A `Dockerfile` and image workflow when `publish.docker` is set (owned by
  [F39](f39-publishing.md)). The Docker image is the supported way to run code execution remotely.
- **Cloudflare Worker.** `generate_cloudflare_worker: true` adds `packages/mcp-server/cloudflare-worker/`:
  a Worker that acts as its own OAuth server, with a consent page that collects the user's API
  credentials. It has no code execution ([MCP remote](https://www.stainless.com/docs/mcp/remote/)).
- **Resource and method tags.** `resources.*.mcp` and `resources.*.methods.*.mcp` (bool or `{tags,
  tool_name, description}`) are accepted. Under code mode their effect is **UNCONFIRMED**; stainlex uses
  `false` to exclude a method from the code tool's permitted set and from the docs index, and keeps
  `tags`, `tool_name` and `description` as docs-index metadata.
- **Runtime behaviour** follows the [target contract](f20-target-contract.md) through the TypeScript SDK.

**Hosted Stainless pieces and their replacement** ([P8](../01-principles/principles.md))

| Stainless piece | Stainlex replacement |
|---|---|
| Hosted code sandbox (`api.stainless.com/api/ai/code-tool`) | Local Deno subprocess, the only mode |
| Hosted docs search (`api.stainless.com/api/projects/<p>/docs/search`) | Index bundled in the package |
| Hosted servers at `*.stlmcp.com` (paid, deprecated) | The user runs the Docker image, the HTTP server or the Cloudflare Worker |
| Install redirector `vscode.stainless.com` | Direct client deeplinks in the README |

**Stainless behaviour honoured**
- Every key in the front-matter, as above. Maturity: experimental
  ([MCP docs](https://www.stainless.com/docs/mcp/)).
- `options.mcp_server.publish.github` and `publish.release` follow [F38](f38-versioning-and-release.md)
  and [F39](f39-publishing.md).
- References: [MCP target](../03-stainless-reference/targets/mcp.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [publishing handover](../04-migration/publishing-handover.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).
- Schema-only, deprecated keys: `enable_get_agentic_help_tool` (the tool was removed) and
  `host.stainless` (Stainless hosting) raise a Warning naming their replacement and have no effect
  ([P1](../01-principles/principles.md)). `targets.node.options.mcp_server` is read as the TypeScript
  key. `options.mcp_server.publish.github.release_assets` and `publish.release.{branch, prerelease}`
  behave as for any target ([machine schema](https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json)).

**Out of scope**
- The legacy one-tool-per-endpoint server and its client-capability schema rewriting
  ([changelog](https://www.stainless.com/changelog/mcp-server-supports-client-capabilities)). Current
  Stainless output no longer generates them.
- Any LLM inside the server; the agent is the client's ([D13](../06-decisions/decision-log.md)).

**Evidence**
- https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (Stainless's machine config schema, Wayback capture of 2026-05-17), retrieved 2026-10-28.
- https://www.stainless.com/docs/mcp/, retrieved 2026-10-28.
- https://www.stainless.com/docs/mcp/remote/, retrieved 2026-10-28.
- https://www.stainless.com/docs/mcp/permissions/, retrieved 2026-10-28.
- https://www.stainless.com/docs/mcp/oauth/, retrieved 2026-10-28.
- https://www.stainless.com/docs/mcp/docker/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://github.com/stainless-api/stainless-api-typescript (packages/mcp-server), retrieved 2026-10-28.
- Notes: [raw 06 §11, §19](../99-method/raw/06-spec-targets-workflow-research.md).

**Acceptance**
1. With networking disabled except to the fixture API, an MCP client lists exactly two tools, runs a
   code-tool script that calls `client.accounts.list()`, and gets a docs-search result.
2. With `blocked_methods: ["accounts\\.delete"]`, a script calling `accounts.delete` is rejected before
   execution.
3. `enable_code_tool: false` and `enable_docs_tool: false` together fail the build with `MCP/NoToolsEnabled`.
4. The server works over stdio and over `--transport=http`, and `/.well-known/oauth-protected-resource`
   returns the configured metadata.
5. No generated file references `stainless.com`, `stlmcp.com` or `api.stainless.com`.

**2026-12-25 (M8 task 726, D179): acceptance 5 is checked by one list.** `tools/check-no-hosted-stainless.mjs` bans `api.stainless.com`, `stlmcp.com`, `vscode.stainless.com`, `stldocs.app`, `@stainless/sdk-json` and `@stainless-api/docs`, beside its four earlier identifiers, in every `--sdk-output` scan. Bare `stainless.com` stays allowed, because a user's own homepage or schema URL may name it, so acceptance 5's `stainless.com` means the hosted hosts only.

**2026-12-25 (M9 lane A, R49): what `mcp: false` and the permissions decide.** A hidden method is always refused by name, whatever the permissions are. Any `mcp: false`, like any permission, also refuses a raw request that matches no known method. The gate judges requests, not names, so a hidden method's request stays allowed while an exposed method sends the same one; the build then raises `MCP/HiddenMethodReachable` (Warning) naming both. `allow_http_gets: false` stops GETs being allowed as a group: a GET that `allowed_methods` matches stays allowed, and with nothing in `allowed_methods` no method is. `blocked_methods` wins over both.

**2026-12-26 (M9 tasks 770 and 771, R83): endpoint tools, after their review.** A tool filter leaves `execute` out unless `code` is named (`--tools=all,code`, or `tools=all,code` in a query), because code could still call what the filter leaves out. A derived name that two methods want ends in a hash for both, so a name never moves to another method. A `tool_name` that cannot be used as it is raises `MCP/ToolNameChanged`. A request that got no answer is reported as sent or not sent, and a write is not sent again unless the API has an idempotency header (F12).

**2026-12-09 (phase 3 planning, [M9 design](../07-implementation/phase-3/m9-mcp-design-v1.md)): conflicts found.** Recorded for the user's rulings; the text above is unchanged until they rule.
- **Deprecated keys.** This page says `enable_get_agentic_help_tool` and `host.stainless` "raise a Warning". The diagnostic catalogue allows only Note for `Config/Deprecated` (`stainless-diagnostics.constant.ts:26`) and for `Migration/HostedServiceKey` (`stainlex-diagnostics.constant.ts:24`), which the migrate key mapping already raises for `host.stainless`. M9 recommends Note for both (M9 design decision 6, pending).
- **`mcp_server.publish.release`.** The MCP package ships as an `extra-files` entry of the SDK's single release-please package (the user's publish ruling, as isaacus does), so `publish.release.{branch, prerelease}` cannot differ from the SDK's values. A differing value raises the existing `Config/KeyNotApplicable` (Warning) naming the SDK's value; an equal one is honoured (M8 task 724, M9 decision 7).
- **The docs dependency on F45.** "Built from the SDK's SDKJSON" is replaced by the minimal local docs index F31 owns ([D131](../06-decisions/decision-log-phase-3.md), proposed): `packages/docs-index` builds it from the SDK model, core writes it into the package, and F45 later builds SDKJSON on the same records. The `depends_on` change is made by the phase renumber (M8 task 713).

**2026-12-26 (M9 task 767, rulings D190–D199): what the built server does.** Where this note and the text above differ, the
note is right. The user guide is [Generate an MCP server](../../docs/targets/mcp-server.md).
- **Part of the TypeScript target (D190),** not a target package of its own.
- **Local only (D191).** Code and documentation search run on the user's machine. The hosted values of
  `--code-execution-mode` and `--docs-search-mode`, and the other flags of older servers, are accepted, and a line says that
  they have no effect (D193).
- **The code tool (D192).** One Deno process for each call, over stdin and stdout, with no write, subprocess or environment
  access beyond the names it needs. It reaches no host but the server's own gate. The server reads the memory of the process four
  times a second and stops it above 1 GB, which is not exact; where it cannot read it, it runs no code.
- **Permissions are enforced on requests (D195),** which replaces "static analysis" above. A gate outside the sandbox judges
  every request by method and path, then adds the credential, so code is not given the key. The gate refuses the field
  `_method` in the query, in forms and other multipart bodies and at the top level of JSON, decodes a compressed answer before it hides the key in it, and ends a request after 30 s. A block wins over an allow. It
  still is not a security boundary around the API: whoever holds the key can call the API without the server. The
  sandbox's security test is open.
- **Docs search (D194)** uses a JSON index in the package, built from SDKJSON.
- **Over HTTP, a caller's headers can only narrow what the operator allows (D196).** The OAuth flow is the Worker's; the Node
  server publishes only the resource metadata.
- **Packaging (D197).** npm, pnpm and Yarn; an MCPB bundle with no Deno in it; a Docker image with
  `publish.docker`. How they are released is in [F39](f39-publishing.md), "npm publishes the SDK and its MCP server".
- **A problem of the server never stops the SDK (760, R93).** Each raises an `Unsupported/Skipped` Warning that names the key
  to correct. The second method with a `tool_name` leaves the server; the SDK keeps it. An image name that no registry
  takes leaves out the Docker files alone. A credential that no environment variable can fill leaves out the server.
- **Deprecated keys are Notes, not Warnings (D198).** `enable_get_agentic_help_tool` and `enable_all_resources` raise
  `Config/Deprecated`, and `host.stainless` raises `Migration/HostedServiceKey`: each has severity Note, the only one both codes
  allow. `enable_all_resources` has no other effect: every method is reachable unless it has `mcp: false`. All three are
  raised since task 740.
- **`build` checks the package (task 765, 2026-12-27).** It compiles the SDK and then the server with the server's own
  `tsconfig.json`, starts it over stdio and lists its tools. On petstore-v3 that adds about 6 s, and 12 s more the first time, for npm (one
  Windows machine, 2026-12-27). A failure is an Error, and the SDK is written. A check
  that cannot run, for want of npm, the network or a cache folder, is a Warning (R93). The Worker's package is not checked. It does not
  run the code tool: the sandbox's acceptance checks (tasks 749 and 779) stay open, awaiting a review by a person.
  **2026-12-27:** the maintainer decided that 0.4.0 is released before that review; the docs recommend turning the tool off until then.
- **Endpoint tools (D199),** `--tools=all` with its filters, are back in scope. In progress.
- **Every key above is honoured since task 740 (2026-12-27).** `mcp_server` raises no error, and the build exits 0. A
  `publish.release.branch` or `publish.release.prerelease` that differs from the SDK's raises `Config/KeyNotApplicable`
  (Warning) naming the SDK's value. `publish.github.release_assets` are attached to the SDK's release, by paths from the
  repository's root (UNCONFIRMED against Stainless). `enable_all_resources` is in `stainlex_keys` because public Stainless
  configs set it and no Stainless document or schema names it; stainlex did not invent it.

**2026-12-26 (M9 task 759, D196, D197): what the Cloudflare Worker does.** `packages/mcp-server/cloudflare-worker` is bundled with
the server's own sources, so a rule of the server has one place.
- **Its own OAuth server, always.** The client gets a token of the Worker, bound to the Worker's address, and never what the
  user signed in with. Clients register themselves (RFC 7591) or name a document of their own (Client ID Metadata
  Documents). The library is `@cloudflare/workers-oauth-provider` 1.5.0 (MIT); its consent and upstream helpers bind each page
  and each `state` to one browser, for one use, and store tokens as hashes and credentials encrypted
  ([guides](https://github.com/cloudflare/workers-oauth-provider/tree/main/docs), read in the published package on
  2026-12-26).
- **How a user signs in.** Without `oauth_authorization_flow`, on a page with one field for each option that is part of a
  credential; an option that belongs to the base URL is never one (R74). With it, at the API's authorization server, after
  the same page has asked for consent, with PKCE, `OAUTH_CLIENT_ID` and `OAUTH_CLIENT_SECRET`; the token fills the client's
  bearer option, and is renewed when the client renews its own. An incomplete flow, one for a client that also requires
  another credential, or one without a Worker, raises `MCP/OAuthFlowUnusable`.
- **Renewals.** One instance renews once for all who ask at the same moment, and a refusal ends a sign-in only when the
  stored grant is still the same. Two instances can still collide, because KV is read late elsewhere and there is no
  Durable Object (R91). A network error, a timeout, 429, 5xx, `invalid_client` and `unauthorized_client` end nothing. Any other
  answer without a token ends the sign-in.
- **The consent page lists the scopes** asked for at the API, as MCP's
  [security best practices](https://modelcontextprotocol.io/docs/2025-11-25/tutorials/security/security_best_practices) require. Every
  client must use PKCE. A stored sign-in with another content, such as one of another Worker, gives 401 and is revoked.
- **The log** has one line for each failure at the API's authorization server: its status, and the error if the standard names it.
- **No code tool:** a Worker starts no program, and the runtime allows neither `eval` nor `new Function`
  ([web standards](https://developers.cloudflare.com/workers/runtime-apis/web-standards/), read 2026-12-26). Tools' inputs are
  therefore checked by `@cfworker/json-schema` 4.1.9 (MIT), not by Ajv.
- **Endpoint tools are on without `--tools=all` (task 772, D199),** since the Worker has no code tool. The query narrows them, and
  `code_exec_permissions` holds for them. There is no limit on parallel calls as on Node: an instance that is cut off could
  never give its place back.
- **When the API answers 401 (R79),** the client gets 401 with `error="invalid_token"`, unless the call may have changed something.
  A sign-in that cannot be renewed ends then, so the client asks the user again and does not renew it for ever.
- **Stateless Streamable HTTP at `/mcp` and `/sse`,** with no Durable Object and without Cloudflare's `agents` library. The older
  transport with SSE is not there: MCP replaced it in protocol 2025-03-26. A client that was given a `/sse` address and speaks
  Streamable HTTP keeps working; one that speaks only the older transport does not.
- **The settings headers are refused,** and the query can only take tools away.
- **Limits of the platform:** 128 MB of memory for an instance, 1 s to start, and 10 ms of processor time for a request on the free
  plan ([limits](https://developers.cloudflare.com/workers/platform/limits/), read 2026-12-26). So the documentation is indexed at
  the first request. The flag `global_fetch_strictly_public` sends the Worker's requests over the public network
  ([flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/), read 2026-12-26).
- **Not tested on Cloudflare itself,** only in its local runtime.

**2026-12-27 (M9 tasks 762, 763 and 773): what the conformance scenarios prove.** `stainlex conformance --target mcp` runs the
`mcp` row over stdio and HTTP, and the row is audited like every other: a run in which nothing passed exits 1.
- **Covered:** acceptance 1, 2 and 4; code that reads a paged list, whose request is retried after a 429 and a 503, and that
  gets an API error; endpoint tools and their filters. An e2e test covers acceptance 3.
- **Permissions by name only.** `mcp-allowed-method`, `mcp-get-methods`, `mcp-blocked-method` and `mcp-blocked-by-config` prove
  that code naming a method it may not call is refused before a program starts.
- **Open: D195, the judging of requests.** No scenario claims it. It waits for the review by a person in task 749, and the
  scenario id `mcp-gate` is kept for it.

---

**2026-12-29 (status).** `in-progress`: the server ships in 0.4. Part of acceptance 1 and part of acceptance 2 stay open until the sandbox review by a person (tasks 749 and 779): `mcp-second-host` (no network but the API) is not written, and no one has reviewed the request-gate tests (D195). Acceptance 3, 4 and 5 pass. Proof: [M9 proof](../07-implementation/phase-3/m9-mcp-proof-v2.md).

---

**Depends on:** [F6](f06-resources-and-methods.md), [F20](f20-target-contract.md), [F21](f21-typescript.md),
[F34](f34-readme-and-repo-scaffolding.md), [F38](f38-versioning-and-release.md), [F39](f39-publishing.md),
[F45](f45-docs-site.md)
**Applies:** [P1, P8, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
