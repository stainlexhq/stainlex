# Spotify MCP server

[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white)](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522spotify_api%2522%252C%2522type%2522%253A%2522stdio%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522spotify-mcp%2522%255D%252C%2522env%2522%253A%257B%2522SPOTIFY_ACCESS_TOKEN%2522%253A%2522your-SPOTIFY_ACCESS_TOKEN%2522%257D%257D)

The MCP server for the Spotify API: it lets an AI assistant look up the API and call it for you.

## Install

Pick your client. Each way starts the server from npm. Put your own value in place of each placeholder (`your-...`).

### Clients with an `mcpServers` setting

Cursor (`~/.cursor/mcp.json`), Claude Desktop (`claude_desktop_config.json`) and most others:

```json
{
  "mcpServers": {
    "spotify_api": {
      "command": "npx",
      "args": [
        "-y",
        "spotify-mcp"
      ],
      "env": {
        "SPOTIFY_ACCESS_TOKEN": "your-SPOTIFY_ACCESS_TOKEN"
      }
    }
  }
}
```

### VS Code

[Install in VS Code](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522spotify_api%2522%252C%2522type%2522%253A%2522stdio%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522spotify-mcp%2522%255D%252C%2522env%2522%253A%257B%2522SPOTIFY_ACCESS_TOKEN%2522%253A%2522your-SPOTIFY_ACCESS_TOKEN%2522%257D%257D)

### Claude Code

```sh
claude mcp add spotify_mcp_api --env SPOTIFY_ACCESS_TOKEN=your-SPOTIFY_ACCESS_TOKEN -- npx -y spotify-mcp
```

### Any client that runs a command

Set these in the environment of the server: `SPOTIFY_ACCESS_TOKEN`.

```sh
npx -y spotify-mcp
```

### Hosts that install MCP bundles

The build also packs the server as an MCP bundle, `spotify_api.mcpb`. It is self-signed: it proves no publisher, and a host or `mcpb verify` may call it not signed. It does not hold Deno, which the `execute` tool needs: install that too.

## What it does

- `search_docs` searches this API's documentation and returns the methods and guides that fit a task, with their signatures and examples.
- `execute` runs TypeScript code that calls the API through a ready-made SDK client, so a model can chain several calls in one step. The code runs in a Deno sandbox. npm installs Deno with the server; if that was left out, install Deno yourself or point `DENO_PATH` at its program.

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

The users of this API sign in with OAuth, and over HTTP only the Cloudflare Worker of this server does that (`generate_cloudflare_worker` in the configuration it was generated with). The server in this package runs over stdio alone.

## Docker

The server is also a Docker image. The commands below run its newest stable version. **Until there is one**, add the tag of the prerelease channel to the name of the image, such as `:alpha` for the version `0.1.0-alpha.1`: without a tag Docker finds nothing.

For a client that starts the server itself, over stdio:

```sh
docker run --rm --interactive --env SPOTIFY_ACCESS_TOKEN docker.io/example/spotify-mcp
```

For clients that reach it over HTTP:

```sh
docker run --rm --publish 127.0.0.1:3000:3000 --env SPOTIFY_ACCESS_TOKEN docker.io/example/spotify-mcp --transport=http
```

Inside the container the server listens on every address, because only a published port leads there. **Publish the port to this machine alone**, as above, unless a proxy with TLS stands in front of the server: `--publish 3000:3000` would open it to your whole network.

Set the variables first: `--env` with a name alone passes on the value they have.

## Cloudflare Worker

`cloudflare-worker/` holds this server as a Cloudflare Worker, for people who should install nothing: they add its address to their assistant and sign in on a page. It has no `execute`, and one tool for each API method in its place. The `README.md` in that folder has the steps to deploy it. It is in the repository of the SDK, not in the npm package.

## Permissions

The server's permissions (`--code-allowed-methods`, `--code-blocked-methods`, `--code-allow-http-gets`) are checked on every call made through the server, and the server enforces them. They are not a security boundary around your API: anyone who holds the API key can call the API without the server. A **scoped API key is still the strongest control**, so use one.

The allowed methods are added to the GETs that `--code-allow-http-gets` or this server's own configuration allows. To allow the named methods alone, add `--code-allow-http-gets=false`.

## License

Apache-2.0
