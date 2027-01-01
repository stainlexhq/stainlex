---
title: Generate an MCP server
description: "Generate an MCP server for your API with stainlex, so an AI assistant can look the API up and call it: how to turn it on, connect a client, limit what an agent may do, and move from Stainless."
order: 3
---

# Generate an MCP server

An MCP server lets an AI assistant, such as Claude, Cursor or VS Code's agent, use your API. (MCP is the
[Model Context Protocol](https://modelcontextprotocol.io).) stainlex writes one next to your TypeScript SDK. It runs on the
machine of the person who uses it, or [on a server of yours](#run-it-remotely), and it calls your API through that SDK.

**The `execute` tool, which runs an agent's code, has not had its security review yet.** Until it has, we recommend that you
[turn it off](#turn-off-the-code-tool). The server can offer one tool for each method of your API instead.

- [Write and connect your first server](#write-and-connect-your-first-server)
- [What an agent may do, and how to limit it](#what-an-agent-may-do-and-how-to-limit-it)
- [Which credential goes where](#which-credential-goes-where)
- [How safe is it to run the agent's code?](#how-safe-is-it-to-run-the-agents-code)
- [Settings](#settings)
- [Give it to your users](#give-it-to-your-users)
- [Run it remotely](#run-it-remotely)
- [Move from a Stainless MCP server](#move-from-a-stainless-mcp-server)
- [When something goes wrong](#when-something-goes-wrong)

This page is about a server for **your** API. To let an agent run the stainlex commands themselves, see
[stainlex mcp](../agents/stainlex-mcp.md).

## Write and connect your first server

You need Node 24 or later, pnpm, bash (on Windows, Git Bash) and an OpenAPI spec. The examples use a small bookshop API;
the [docs site guide](../guides/docs-site/index.md#write-your-first-site) has such a spec to copy.

**1. Set stainlex up,** in the folder of the spec. Skip this if you have a `stainlex.yml`:

```sh
npx @stainlex/cli init --org Bookshop
```

**2. Turn the server on.** In `stainlex.yml`, add two lines to the TypeScript target:

```yaml
targets:
  typescript:
    package_name: bookshop
    edition: typescript.2025-10-10
    options:
      mcp_server: true
```

**3. Build:**

```sh
npx @stainlex/cli build --skip-tests
```

The build also compiles the server once, to check it. The first time, npm downloads the packages for that into stainlex's
cache. Without `--skip-tests` it starts the server too, and asks for its tools. It runs no code of an agent.

The server is in `sdks/typescript/packages/mcp-server`, and its `README.md` is written for the people who will use it.

**4. Install and compile** the SDK and the server:

```sh
cd sdks/typescript
./scripts/bootstrap
./scripts/build-all
```

This also installs [Deno](https://deno.com), which runs the agent's code.

**5. Connect a client.** With Claude Code, in the folder where you work, limited to requests that only read:

```sh
claude mcp add --scope project bookshop --env BOOKSHOP_API_KEY=your-key -- node /path/to/sdks/typescript/packages/mcp-server/dist/index.js --code-allow-http-gets
```

It writes `.mcp.json`. Most other clients take the same thing as JSON:

```json
{
  "mcpServers": {
    "bookshop": {
      "command": "node",
      "args": [
        "/path/to/sdks/typescript/packages/mcp-server/dist/index.js",
        "--code-allow-http-gets"
      ],
      "env": { "BOOKSHOP_API_KEY": "your-key" }
    }
  }
}
```

Use the full path. **The file now holds a key: do not commit it.** The name of the variable is the `read_env` of the option in `stainlex.yml`.

**6. Ask the assistant something**, such as "Which books does the shop have?". It has two tools:

| Tool | What it does |
|---|---|
| `search_docs` | Searches the methods, parameters and examples of your API. The index is in the package, so nothing is sent anywhere |
| `execute` | Runs TypeScript that the assistant writes, with a client of your SDK. One run can loop over pages, filter and combine, and return only the answer |

## What an agent may do, and how to limit it

**By default, everything your API key may do.** The agent's code can call every method of the SDK, the ones that delete and pay
included, and it can also send requests to your API that no SDK method sends. Decide on this before you connect a client.

**The strongest limit is the key.** Give the server a key that can do only what the agent needs. The server's own settings apply
only to calls that go through the server.

Then limit the methods. The server checks every request, not only the text of the code, and names of methods are as in the SDK,
such as `books.delete`:

| You want | Start the server with |
|---|---|
| Only read: every method that sends a GET | `--code-allow-http-gets` |
| Only read, and also create books | `--code-allow-http-gets '--code-allowed-methods=^books\.create$'` |
| Only the methods you name | `--code-allow-http-gets=false '--code-allowed-methods=^books\.create$'` |
| Everything but some methods | `'--code-blocked-methods=^books\.delete$'` |
| No calls at all, only the documentation | `--no-tools=code` |

- The values are regular expressions. `list` matches every method with `list` in its name, so write `^books\.list$` for one
  method.
- A block always wins over an allow.
- With any of these set, requests that match no SDK method are refused too.
- A pattern that matches nothing gets a warning in the server's log at start, with the nearest name. Read it once: a block with a typing mistake blocks nothing.
- The field `_method`, by which some APIs take another method, is refused in a query, in a form or another `multipart` body, and at the top level of a JSON object. The server reads each such body for that, so one may have 8 MB, and one that it cannot read is refused.
- "Only GET" means "only read" when your API keeps to that. A GET that changes something is still allowed.

To set the limits for everyone who uses your server, put them in `stainlex.yml`. Use single quotes, or YAML reads the backslash:

```yaml
mcp_server:
  code_exec_permissions:
    allow_http_gets: true
    allowed_methods: ['^books\.create$']
    blocked_methods: ['^books\.delete$']
```

A person who starts the server can change `allow_http_gets` and `allowed_methods` with the flags, because the server is theirs. Their blocks are added to yours.

To hide one method from agents, set `mcp: false` on it. Code can then not call it, whatever the flags say. If another method
sends the same request, that one still can, and the build warns you:

```yaml
resources:
  books:
    methods:
      delete:
        endpoint: delete /books/{id}
        mcp: false
```

**What comes back is data, not instructions.** Text from your API can hold anything, also a sentence that tells the assistant to
do something. The server marks search results as quoted text and tells the assistant that they are not instructions. The results
of `execute` come back as your API gave them. An assistant can still be misled, so do not rely on this: limit the key and the
methods, and keep your client's own question before each call switched on for methods that change something.

## Which credential goes where

- **The API key goes into the environment of the server**, under `env` in the client's settings. Never write it into a prompt,
  `stainlex.yml` or your spec.
- **The server adds the key to a request after it has checked the request.** The agent's code does not get it: it sees a
  stand-in, `held-by-the-mcp-server`. If the key appears in a result as it was sent, the server hides it. It decodes a compressed answer for that, cuts it off above 64 MB and says so, and refuses one that is not in gzip, deflate or Brotli.
- **The server starts without a key.** `search_docs` works, and `execute` says which variable is missing.
- **Who sees the data:** results go to the assistant, and so to whoever runs its model. The server sends nothing to stainlex or to Stainless.

## How safe is it to run the agent's code?

Each run is a separate Deno process that ends with the run. Deno lets it reach only the server itself, which passes allowed
requests on to your API. It has no other network, starts no programs and writes no files. It may read only package files: the
server's own and those installed beside it. A run may take 5 minutes, a request 30 seconds with its whole answer, and a result 100,000 characters. A stream or a download that takes longer than 30 seconds is ended, and the result says so.

The code may take 512 MB of memory for its objects, and its process 1 GB in all. The second limit is not exact: the server reads the memory about four times a second and stops the process above it, so quick code can have more for a moment. On macOS, memory that the system has compressed or moved to the disk is not counted. Where the server cannot read the memory, it runs no code; on Windows it needs PowerShell for that. If others use your server, set a limit from outside too, such as `docker run --memory=4g`, with a `--max-code-runs` that fits it.

**Do not take this as a promise against hostile code:** running code has not had its security review yet. If you use it, run the
server where a mistake is affordable, with a key that can do little, and let nobody you do not trust send it code.

### Turn off the code tool

Set `enable_code_tool: false` under `mcp_server` in `stainlex.yml` and build again. Or start a server that is built already with
`--no-tools=code`. Add `--tools=all` where the server is started to get one tool for each method of your API.

## Settings

In `stainlex.yml`, `mcp_server` is `true` or a group of settings:

| Setting | Default | What it does |
|---|---|---|
| `package_name` | the SDK's name with `-mcp` | The npm name of the server |
| `instructions` | none | Text the assistant gets after the server's own instructions, such as "Prices are in pence." |
| `enable_docs_tool` | `true` | `false` leaves out `search_docs` |
| `enable_code_tool` | `true` | `false` leaves out `execute` |
| `code_exec_permissions` | no limit | See [above](#what-an-agent-may-do-and-how-to-limit-it) |
| `generate_cloudflare_worker` | `false` | `true` adds the server [as a Cloudflare Worker](#as-a-cloudflare-worker) |
| `oauth_authorization_flow` | none | How users of the Worker sign in at [your own OAuth server](#as-a-cloudflare-worker) |

Leave at least one tool on: with none, the build fails with `MCP/NoToolsEnabled`.

The person who starts the server has these flags. Each is also an environment variable: `--docs-dir` is
`MCP_SERVER_DOCS_DIR`.

| Flag | What it does |
|---|---|
| `--tools`, `--no-tools` | The tools to offer or to leave out: `code`, `docs`. `--tools=all` adds one tool for each method of the API |
| `--resource`, `--operation`, `--tag`, `--tool` | With `--tools=all`: only these methods. With `--no-` in front, such as `--no-tag`, all but these |
| `--transport=http`, `--port`, `--host`, `--public-url` | See [Run it remotely](#run-it-remotely) |
| `--code-allow-http-gets`, `--code-allowed-methods`, `--code-blocked-methods` | See [above](#what-an-agent-may-do-and-how-to-limit-it) |
| `--docs-dir` | A folder of Markdown files for `search_docs` to search as well |
| `--custom-instructions-path` | A text file that replaces the instructions |
| `--debug`, `--log-format` | More log lines; `json` or `pretty`. The log goes to stderr |

`--help` lists them all.

## Give it to your users

Your users start the server from npm, with `npx -y bookshop-mcp`. For that, publish the SDK, then the folder
`packages/mcp-server/publish`, which the build fills. Both have the same version, and the server needs that version of the
SDK. The folder above it is marked private. With `publish.npm` set, the `Publish NPM` workflow does that for each release:

- **The server goes to the registry your SDK goes to,** also when only the `.npmrc` in the SDK's root names it.
- **A new server is as visible as your SDK.** Or set `publishConfig.access` in `packages/mcp-server/package.json` to `public`
  or `restricted`. You must if the registry hides who may see your SDK: the release then stops. A server it has keeps its level.
- **The server is not published to npm,** and the log says why, when it would go to another registry, or be private with a
  name that has no scope. The SDK, the bundle and the Docker image still come out.
- **Claim a server name without a scope on npm before you share the README:** `npx -y <name>` runs whatever package holds it.
- **With trusted publishing, publish the server once by hand first.** The first publish needs a token. Then allow
  `npm publish` in its trusted publisher, and release within two days. For a private server also set `publishConfig.access`.

The server's `README.md` then has the text to copy for each client, and a button that installs it in VS Code.
The build also writes a bundle, `bookshop_api.mcpb`, for assistants that install MCP bundles. It holds the server and the SDK, but
not Deno, which `execute` needs on that computer. It is self-signed: it proves no publisher, and an assistant may call it unsigned.

## Run it remotely

Run it over HTTP on your machine, as a [Docker image](#as-a-docker-image), or as a [Cloudflare Worker](#as-a-cloudflare-worker).

### Over HTTP

```sh
npx -y bookshop-mcp --transport=http --port=3000 --public-url=https://mcp.bookshop.example --no-client-header-overrides
```

- **It listens on this machine only,** at `/`, until you add `--host`. It speaks plain HTTP, so put a proxy with HTTPS in front.
- **Set no API key in its environment when others can reach it.** A caller without a credential would use yours. Callers send
  their own with each request, as `Authorization: Bearer` when your API takes that, or in a header that the generated
  `README.md` names.
- **Callers sign in by themselves** when you set `oauth_resource_metadata` in `stainlex.yml`: their assistant then learns
  which authorization server to use. Your API has to check the tokens.
- **`execute` runs the callers' code on your machine.** Until its security review is done, [turn it off](#turn-off-the-code-tool).

The generated `README.md` lists the headers and the other flags.

### As a Docker image

```yaml
mcp_server:
  publish:
    docker: bookshop/mcp
```

Each release then builds the image and pushes it to Docker Hub. The repository needs the variable `DOCKERHUB_USERNAME` and
the secret `DOCKERHUB_TOKEN`. For another registry, write `docker` as a group with `image_name: bookshop/mcp` and
`registry: ghcr.io`; the login keeps its two names. The generated `README.md` has the commands that run the image.

- **The image contains your SDK.** For a private SDK, create a private image repository before the first release.
- **Give Docker the `release_environment` of npm** when npm uses a token. Otherwise the build leaves Docker out, with a warning.
- **Publish its port to your machine alone,** `--publish 127.0.0.1:3000:3000`, unless a proxy with HTTPS stands in front.
- **`latest` is the newest stable version.** Until there is one, name the channel, such as `bookshop/mcp:alpha`.

### As a Cloudflare Worker

A [Worker](https://developers.cloudflare.com/workers/) is for people who should install nothing. They add its address to
their assistant and sign in on a web page. You need a Cloudflare account.

**1. Turn it on** in `stainlex.yml`, and build as [above](#write-and-connect-your-first-server):

```yaml
mcp_server:
  generate_cloudflare_worker: true
```

**2. Deploy it.** The Worker is in `packages/mcp-server/cloudflare-worker`. After `./scripts/bootstrap` and
`./scripts/build-all` in the SDK:

```sh
cd packages/mcp-server/cloudflare-worker
npm install
npx wrangler kv namespace create OAUTH_KV
```

The last command prints an id. Put it into `wrangler.jsonc`, in place of `<your-kv-namespace-id>`. If your API client needs
settings besides the credentials, the Worker's `README.md` names them: add each under `vars` in the same file. Then:

```sh
npm run deploy
```

The next build writes `wrangler.jsonc` anew, without your id, `vars` and routes. Build with `--integrate`, which keeps your
edits, or put them back before you deploy.

**3. Connect.** The command prints the address of the Worker. Add it to your assistant with `/mcp` at its end.

What to know before you do:

- **No `execute`.** A Worker cannot start the program that runs the agent's code. It has `search_docs`, and one tool for each
  method of your API, such as `create_books`. The [limits on methods](#what-an-agent-may-do-and-how-to-limit-it) in
  `stainlex.yml` hold there too.
- **For a large API, ask for fewer tools in the address,** because some assistants refuse more than about a hundred:
  `/mcp?operation=read`, `/mcp?resource=books` or `/mcp?tools=docs`.
- **Each user signs in with their own credentials.** The Worker's page asks for them. The assistant gets a token that the
  Worker makes, which is good for this Worker alone, and never the credentials. They are stored encrypted in your
  Cloudflare account, and a sign-in ends after 30 days without use.
- **Put no key of yours into the Worker.** Anyone can open its sign-in page.
- **Cloudflare's free plan gives each request 10 ms of processor time**
  ([limits](https://developers.cloudflare.com/workers/platform/limits/), read on 2026-12-26). A large API can need more for
  its first search.

**When your API has an OAuth server of its own,** let users sign in there instead of typing a key:

```yaml
mcp_server:
  generate_cloudflare_worker: true
  oauth_authorization_flow:
    authorization_url: https://auth.bookshop.example/authorize
    token_url: https://auth.bookshop.example/token
    scopes: [books:read]
```

Register an app at that server, with the redirect address `https://<your-worker>/callback`. Give the Worker the app's id
and secret with `npx wrangler secret put OAUTH_CLIENT_ID` and `npx wrangler secret put OAUTH_CLIENT_SECRET`. The Worker
keeps the token of your API to itself and renews it. This needs a bearer token scheme in your spec, and no other required
credential: the build reports `MCP/OAuthFlowUnusable` when the flow cannot work. Only the Worker runs this flow: with the
setting, the server itself does not start over HTTP.

When users cannot sign in, look at `OAUTH_CLIENT_SECRET` first. `npx wrangler tail` shows the error of your OAuth server.

## Move from a Stainless MCP server

The config is the same. `mcp_server` and its settings keep their names, and `targets.node` is read as
`targets.typescript`. What the table says about Stainless is from its [MCP pages](https://web.archive.org/web/20260715140016/https://www.stainless.com/docs/mcp/)
(archived 2026-07-15, read on 2026-12-26) and the servers it generated; its own docs pages are offline.

| In Stainless | In stainlex |
|---|---|
| Two tools, `execute` and `search_docs` | The same names and inputs, so clients keep working. The order of search results can differ |
| Code runs in Stainless's hosted sandbox, or on the user's machine | It always runs on the user's machine, in Deno. `--code-execution-mode=stainless-sandbox` is accepted and has no effect |
| Search asks Stainless's API, or runs on the user's machine | It always runs on the user's machine. `--docs-search-mode=stainless-api` is accepted and has no effect |
| `--stainless-api-key`, `--client`, `--capability`, `--tools=dynamic` | Accepted with no effect, each with a line that says so |
| The filters `--resource`, `--operation`, `--tag` and `--tool` | They choose among the tools of `--tools=all`, and `execute` is then left out unless you name it. They do not limit `execute`: use the `--code-` flags for that |
| Hosting at `*.stlmcp.com` | stainlex hosts nothing. Deploy the [Cloudflare Worker](#as-a-cloudflare-worker) to your own account |
| The get-agentic-help tool | No counterpart. Stainless removed it as well |
| `enable_get_agentic_help_tool`, `enable_all_resources`, `host.stainless` | Accepted with no effect. The build prints a note for each |
| `publish.release` of the server | The SDK's own applies, because one release ships both. A different value gets a warning |

### Replace a Cloudflare Worker that Stainless generated

If you deployed the Worker that Stainless wrote, these things change:

1. **The name decides the address.** The new `wrangler.jsonc` has a name made from the package's. Deployed like that, it is a
   second Worker at a new address, and your users stay on the old one. To keep the address, put the old `name`, `routes` and
   `vars` into the new file.
2. **The old Durable Object has to be deleted, if you keep the name.** The new Worker has none. Copy the `migrations` list of the
   old `wrangler.jsonc`, and add an entry with a new `tag` and the old class, which is `MyMCP` unless you renamed it. Leave the
   `durable_objects` binding out:

   ```json
   "migrations": [
     { "tag": "v1", "new_sqlite_classes": ["MyMCP"] },
     { "tag": "v2", "deleted_classes": ["MyMCP"] }
   ]
   ```

   **This deletes the data of that class for good,** and going back to the old Worker does not bring it back. So deploy the new
   Worker under its own name first, try it, and only then take over the old name. If your old file has `exports` in place of `migrations`, write
   `"exports": { "MyMCP": { "type": "durable-object", "state": "deleted" } }` instead: a file cannot have both. The rules are in
   Cloudflare's pages on [`migrations`](https://developers.cloudflare.com/durable-objects/reference/durable-object-class-migrations-legacy/)
   and on [`exports`](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/) (both read on
   2026-12-26).
3. **Users sign in once more.** Create a new KV namespace. With the old one, a sign-in that the new Worker cannot read is ended,
   and the user is asked again.
4. **`/sse` speaks Streamable HTTP,** as `/mcp` does. A client that knows only the older transport cannot connect.
5. **`execute` is gone,** and each method of your API has a tool in its place.

For what else moves with an SDK, see the
[Stainless SDK migration guide](../cli/quickstarts/migrate-from-stainless.md).

## When something goes wrong

| What you see | What to do |
|---|---|
| `The MCP server of the typescript SDK was written but not checked` | The message says why: often the packages for the check could not be installed. Build once with access to the npm registry and to a cache folder it can write to (`STAINLEX_CACHE_DIR`). The SDK and the server are written |
| The build reports `The typescript MCP server lint step failed` | The server does not compile. The SDK is written and works without it. Please report it to stainlex |
| `The API client needs BOOKSHOP_API_KEY` | Set the variable under `env` in the client's settings, and restart the server |
| `Running code needs Deno, which was not found` | Install the server with its optional packages, or install Deno, or set `DENO_PATH` to the full path of the program |
| `this server does not let code call …` | The method is hidden or not allowed. See [above](#what-an-agent-may-do-and-how-to-limit-it) |
| `The code was not run, because it does not fit the SDK` | The assistant's code has a type error. It gets the message and can correct the code itself |
| `There is no tool to offer` | The settings, flags and filters leave out every tool |
