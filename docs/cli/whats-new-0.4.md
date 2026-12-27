---
title: What's new in stainlex 0.4
description: "stainlex 0.4.0: a generated MCP server, CLI and docs site for your API, stainlex as tools for coding agents, one config file, and imports from Stainless, Fern, Speakeasy and Mintlify."
order: 9
group: Reference
---

# What's new in stainlex 0.4

From one OpenAPI spec, stainlex now writes more than SDKs: an MCP server, a command-line tool and a docs site for your API.

**Coming from 0.3?** Your config has to move first, with one command: see [Upgrade to stainlex 0.4](upgrade-to-0.4.md).

## An MCP server for your API

With an MCP server, an AI assistant such as Claude or Cursor can look your API up and call it. Turn it on in `stainlex.yml`,
and the next build writes it beside your TypeScript SDK:

```yaml
targets:
  typescript:
    options:
      mcp_server: true
```

```sh
npx @stainlex/cli build --target typescript
```

- The `search_docs` tool searches your API's methods and examples. The index is in the package.
- It can also give the assistant one tool for each method of your API; the guide names the option.
- It runs with Node on the user's machine, or over HTTP on a server of yours.
- It can also be a Cloudflare Worker, where users sign in on a web page.
- Each release can publish it as a Docker image too, for a client on the same machine or over HTTP.
- With `publish.npm` set, each release publishes it to npm after the SDK. A new server package is never more visible than your
  SDK.

The `execute` tool runs TypeScript that the assistant writes, in a separate Deno process that can reach only your API.
**It has not had its security review yet, so we recommend that you
[turn it off](../targets/mcp-server.md#turn-off-the-code-tool) for now.** The Cloudflare Worker does not have this tool.

Guide: [Generate an MCP server](../targets/mcp-server.md).

## A command-line tool for your API

The tool is a Go program with one command for each method, on top of your Go SDK. It has completion, a man page,
paging, and output as JSON, YAML or plain text.

```sh
npx @stainlex/cli init --org Bookshop --target go --target cli
```

Name the CLI's repository in `stainlex.yml`, then run `npx @stainlex/cli build`. The release files for macOS, Linux and
Windows are written too.

Guides: [Generate a CLI for your API](../targets/cli.md) and [Release a CLI](guides/release-a-cli.md).

## A docs site

The site has a reference page for every method, in each of your SDK languages and in plain HTTP, beside the guides you write.
It is an Astro project that you own, with search, Markdown pages and `llms.txt`. Add `docs: {}` under `targets` and an output
path, as the guide shows. Then:

```sh
npx @stainlex/cli docs
```

Guide: [Generate an API docs site](../guides/docs-site/index.md).

## Code samples for the docs tool you have

If you stay on Mintlify, ReadMe, Redocly, Bump.sh or GitBook, stainlex can write a copy of your spec with an SDK sample on
every endpoint. Set `openapi.code_samples` and add `targets.openapi`, with an output path for it. `npx @stainlex/cli build` then
writes `openapi.with-code-samples.yml`.

Guide: [You stay on your docs tool](../guides/docs-site/index.md#you-stay-on-mintlify-readme-redocly-bumpsh-or-gitbook).

## stainlex for coding agents

`stainlex mcp` gives an agent the stainlex commands as tools. By default it can change nothing and uses no network.

```sh
claude mcp add --transport stdio --scope project stainlex -- npx -y @stainlex/cli@0.4.0 mcp
```

`stainlex explain` is new too. It explains a diagnostic code or a config key: `npx @stainlex/cli explain Migration/NotMigrated`.

Reference: [`stainlex mcp`](commands/mcp.md) and [`stainlex explain`](commands/explain.md).

## One config file, and imports from four tools

The config is always `stainlex.yml`. `init` finds a Stainless, Fern, Speakeasy or Mintlify project and imports it once. See
what it would do first; this changes nothing:

```sh
npx @stainlex/cli migrate
```

Then run `npx @stainlex/cli init`. Unless you pass `--allow-dirty`, it works only when git can restore every file it
touches. It prints the commands that undo it. What cannot be carried over is listed.

Guide: [Move from Stainless](quickstarts/migrate-from-stainless.md).

## What changes for you

- **`stainless.yml` is no longer found by itself.** Run `init` once, or name the file with `--config stainless.yml`.
- **`targets.cli`, `targets.docs` and `targets.openapi` are now built.** 0.3 ignored them. `init` gives each an output path, or
  turns a CLI that cannot be built off and says why.
- **`--format json` prints `schemaVersion: 8`.**
- **A build replaces the output folder of an SDK,** `node_modules` in it too, and keeps lock files. Install again after a build. Your own
  changes are kept only with [`build --integrate`](commands/build.md).
- **Go SDKs:** a list with a `cursor_id` that starts with `ending_before` now pages backward. Before, it asked for a wrong
  second page.

Every step, CI included, is in [Upgrade to stainlex 0.4](upgrade-to-0.4.md).

## Known limits

- **SDKs** are written in TypeScript, Python and Go only. The [support matrix](../targets/support-matrix.md) lists the shapes
  each target refuses.
- **The MCP server needs the TypeScript SDK,** and the CLI needs the Go SDK.
- **The MCP server's `execute` tool** has not had its security review yet.
  [Turn it off](../targets/mcp-server.md#turn-off-the-code-tool) until it has.
- **The MCP server's Worker** speaks Streamable HTTP only, so a client that knows just the older SSE transport cannot
  connect. It was tried, deployed, with Claude Code, and not yet with other assistants.
- **The CLI** has no flags for retries, timeouts or extra headers. Its release steps were tested on local repositories, not on
  GitHub. `stainlex adopt` cannot take over an existing CLI.
- **The docs site** does not show the commands of the CLI, webhook events or several versions of an API.
- **Imports** from Fern, Speakeasy and Mintlify carry over what stainlex has a setting for. Compare the new SDK with the old one
  before you publish.
