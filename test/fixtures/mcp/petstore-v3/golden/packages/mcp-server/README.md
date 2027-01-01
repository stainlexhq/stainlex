# Petstore MCP server

[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white)](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522petstore_api%2522%252C%2522type%2522%253A%2522stdio%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522petstore-mcp%2522%255D%252C%2522env%2522%253A%257B%2522PETSTORE_API_KEY%2522%253A%2522your-PETSTORE_API_KEY%2522%252C%2522PETSTORE_OAUTH_TOKEN%2522%253A%2522your-PETSTORE_OAUTH_TOKEN%2522%257D%257D)

The MCP server for the Petstore API: it lets an AI assistant look up the API and call it for you.

## Install

Pick your client. Each way starts the server from npm. Put your own value in place of each placeholder (`your-...`).

### Clients with an `mcpServers` setting

Cursor (`~/.cursor/mcp.json`), Claude Desktop (`claude_desktop_config.json`) and most others:

```json
{
  "mcpServers": {
    "petstore_api": {
      "command": "npx",
      "args": [
        "-y",
        "petstore-mcp"
      ],
      "env": {
        "PETSTORE_API_KEY": "your-PETSTORE_API_KEY",
        "PETSTORE_OAUTH_TOKEN": "your-PETSTORE_OAUTH_TOKEN"
      }
    }
  }
}
```

### VS Code

[Install in VS Code](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522petstore_api%2522%252C%2522type%2522%253A%2522stdio%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522petstore-mcp%2522%255D%252C%2522env%2522%253A%257B%2522PETSTORE_API_KEY%2522%253A%2522your-PETSTORE_API_KEY%2522%252C%2522PETSTORE_OAUTH_TOKEN%2522%253A%2522your-PETSTORE_OAUTH_TOKEN%2522%257D%257D)

### Claude Code

```sh
claude mcp add petstore_mcp_api --env PETSTORE_API_KEY=your-PETSTORE_API_KEY --env PETSTORE_OAUTH_TOKEN=your-PETSTORE_OAUTH_TOKEN -- npx -y petstore-mcp
```

### Any client that runs a command

Set these in the environment of the server: `PETSTORE_API_KEY`, `PETSTORE_OAUTH_TOKEN`.

```sh
npx -y petstore-mcp
```

### Hosts that install MCP bundles

The build also packs the server as an MCP bundle, `petstore_api.mcpb`. It is self-signed: it proves no publisher, and a host or `mcpb verify` may call it not signed. It does not hold Deno, which the `execute` tool needs: install that too.

## What it does

- `search_docs` searches this API's documentation and returns the methods and guides that fit a task, with their signatures and examples.
- `execute` runs TypeScript code that calls the API through a ready-made SDK client, so a model can chain several calls in one step. The code runs in a Deno process of its own. npm installs Deno with the server; if that was left out, install Deno yourself or point `DENO_PATH` at its program.

### One tool for each API method

With `--tools=all` the server also offers one tool for each method, such as `create_users`. Choose which with `--resource`, `--operation` (`read` or `write`), `--tag` and `--tool`, or leave some out with `--no-resource`, `--no-operation`, `--no-tag` and `--no-tool`, which always win:

```sh
--tools=all --operation=read --no-tag=internal
```

Over HTTP, a request can narrow the choice further in its query: `?resource=users&no_operation=write`.

- **Use it** when an assistant should have a few known methods, when a person approves each call by its name, or when Deno cannot be installed.
- **Keep the default** for anything larger. Each method adds 500 to 2,000 characters to the list of tools, so 1,000 methods with ordinary models make about 1.1 million, while the default tools stay the same size for any API. Some clients refuse more than about a hundred tools in all, and others read the whole list first.

The tools accept the values that the API had when this package was built. When the API gains a value for a field with a fixed list, install a newer version. An answer may have 8 MB. Four calls run at once for each program that `--max-code-runs` allows, and further ones wait as code does.

When you use any of these options, `execute` is left out, because code could still call a method that has no tool; to have both, name it: `--tools=all,code`, or `tools=all,code` in a query. To block methods for good, use the permissions below, which hold for all tools.

## Running it remotely

With `--transport=http` the server answers MCP requests at `/`, for any number of callers at once. It listens on this machine only, unless `--host` names another address:

```sh
npx -y petstore-mcp --transport=http --port=3000
```

A caller can send its own credentials with each request, as `Authorization: Bearer` or `Authorization: Basic` when the API has that scheme, or in the headers below. None of the credentials in the server's environment is used for such a request. **A caller that sends none uses the server's**, so set none there when others can reach the server.

| Header | Option | Environment variable |
| --- | --- | --- |
| `x-petstore-api-key` | api\_key | `PETSTORE_API_KEY` |
| `x-petstore-petstore-auth-value` | petstore\_auth\_value | `PETSTORE_OAUTH_TOKEN` |

Two more headers hold a JSON object each. `x-stainless-mcp-client-envs` sets environment variables of the API client for one request, but never the address of the API; when the API client puts a variable into the path or the body of its calls, a request that sets one is refused. The server's own values that a caller does not replace, and that are no credentials, stay in use. `x-stainless-mcp-client-permissions` takes `allow_http_gets`, `allowed_methods` and `blocked_methods`, and can only narrow what the server allows. `--no-client-header-overrides` turns both off, and a request that has either is then refused.

When clients reach the server under a name, give its address with `--public-url`, such as `--public-url=https://mcp.example.com`: requests for any other name are then refused, except `localhost` and IP addresses. The server answers at `/` alone, so when the address has a path, the proxy in front must take that path away. Requests from web pages are refused too, unless `--allowed-origins` lists the origin of the page. The server speaks plain HTTP, so put a proxy with HTTPS in front of it. `GET /health` answers `OK`.

Code runs in a program of its own for each call. As many run at once as the machine has processors, 8 at most; `--max-code-runs` sets another number. Further calls wait for ten seconds and are then told that the server is busy. With two or more places, one caller never has them all.

## Before you make it public

- [ ] Give the server a **scoped API key**, one that can do only what the server is for, never an administrator key.
- [ ] Leave the credentials out of the **server's environment**, and let each user send their own.
- [ ] Start it with **`--no-client-header-overrides`**, so a client cannot set values of the API client through headers.

## Permissions

The server's permissions (`--code-allowed-methods`, `--code-blocked-methods`, `--code-allow-http-gets`) are checked on every call made through the server, and the server enforces them. They are not a security boundary around your API: anyone who holds the API key can call the API without the server. A **scoped API key is still the strongest control**, so use one.

The allowed methods are added to the GETs that `--code-allow-http-gets` or this server's own configuration allows. To allow the named methods alone, add `--code-allow-http-gets=false`.

## License

Apache-2.0
