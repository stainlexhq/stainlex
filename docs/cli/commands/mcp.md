---
title: stainlex mcp
description: "Serve the stainlex commands to a coding agent as MCP tools over stdio."
order: 1
group: Agents
---

# stainlex mcp

<!-- generated:start -->
Serves the stainlex commands to a coding agent as MCP tools over stdin and stdout. The tools are the commands on this reference, with the same arguments and options. By default they are read-only and use no network. An agent's client starts it for you; you do not run it by hand.

**Usage**

```sh
stainlex mcp [flags]
```

**Flags**

- `--cwd <dir>`

  the directory every tool runs in (default: the launch directory)

- `--allow <level>`

  what the tools may do: read changes nothing and stays offline, write also writes files, remote also uses the network (default: `read`)

  Choices: read, write, remote

- `--toolsets <slugs>`

  the command groups to serve, comma-separated, or all (default: `get-started,build-and-release,migrate`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it runs until it is stopped.

**Tools**

| Tool | Command | Toolset | Lowest `--allow` |
|---|---|---|---|
| `build` | [`stainlex build`](build.md) | `build-and-release` | `write` |
| `lint` | [`stainlex lint`](lint.md) | `get-started` | `read` |
| `schema` | [`stainlex schema`](schema.md) | `get-started` | `read` |
| `spec` | [`stainlex spec`](spec.md) | `get-started` | `read` |
| `explain` | [`stainlex explain`](explain.md) | `get-started` | `read` |
| `init` | [`stainlex init`](init.md) | `get-started` | `write` |
| `diff` | [`stainlex diff`](diff.md) | `build-and-release` | `read` |
| `migrate` | [`stainlex migrate`](migrate.md) | `migrate` | `read` |
| `preview` | [`stainlex preview`](preview.md) | `build-and-release` | `remote` |
| `adopt` | [`stainlex adopt`](adopt.md) | `migrate` | `remote` |
| `release_status` | [`stainlex release status`](release-status.md) | `build-and-release` | `read` |
| `conformance` | [`stainlex conformance`](conformance.md) | `test` | `write` |
| `workspace_init` | [`stainlex workspace init`](workspace-init.md) | `migrate` | `write` |
| `workspace_status` | [`stainlex workspace status`](workspace-status.md) | `migrate` | `read` |
| `monitor_init` | [`stainlex monitor init`](monitor-init.md) | `monitor` | `write` |
| `monitor_import_runscope` | [`stainlex monitor import runscope`](monitor-import-runscope.md) | `monitor` | `write` |
| `monitor_generate` | [`stainlex monitor generate`](monitor-generate.md) | `monitor` | `write` |
| `monitor_bundle` | [`stainlex monitor bundle`](monitor-bundle.md) | `monitor` | `write` |
| `monitor_setup` | [`stainlex monitor setup`](monitor-setup.md) | `monitor` | `remote` |
| `monitor_explain` | [`stainlex monitor explain`](monitor-explain.md) | `monitor` | `read` |
| `monitor_schema` | [`stainlex monitor schema`](monitor-schema.md) | `monitor` | `read` |
| `monitor_dashboard` | [`stainlex monitor dashboard`](monitor-dashboard.md) | `monitor` | `remote` |
| `postman_setup` | [`stainlex postman setup`](postman-setup.md) | `postman` | `remote` |
| `postman_generate` | [`stainlex postman generate`](postman-generate.md) | `postman` | `write` |
| `postman_push` | [`stainlex postman push`](postman-push.md) | `postman` | `remote` |

**Install**

Add `--allow` or `--toolsets` after `mcp` to widen what the agent gets.

<!-- x-release-please-start-version -->
Claude Code, for everyone who works on the repository:

```sh
claude mcp add --transport stdio --scope project stainlex -- npx -y @stainlex/cli@0.2.0 mcp
```

VS Code and any other client that reads `.mcp.json` in the repository:

```json
{
  "mcpServers": {
    "stainlex": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@stainlex/cli@0.2.0", "mcp"]
    }
  }
}
```

Cursor, in `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "stainlex": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@stainlex/cli@0.2.0", "mcp", "--cwd", "${workspaceFolder}"]
    }
  }
}
```

VS Code, for your user profile instead:

```sh
code --add-mcp '{"name":"stainlex","type":"stdio","command":"npx","args":["-y","@stainlex/cli@0.2.0","mcp"]}'
```

The same from PowerShell:

```powershell
code --add-mcp '{\"name\":\"stainlex\",\"type\":\"stdio\",\"command\":\"npx\",\"args\":[\"-y\",\"@stainlex/cli@0.2.0\",\"mcp\"]}'
```
<!-- x-release-please-end -->

An agent with a shell can install the skill instead, and run the commands itself:

```sh
npx skills add stainlexhq/stainlex
```
<!-- generated:end -->

## Rules

- `--allow read` is the default: it serves the commands and options that change nothing. `write` adds the ones that write files. `remote` adds the ones that use the network, toolchain downloads included.
- Below `remote`, every command that can work offline is forced to: `stainlex build --offline`, `stainlex diff --offline` and `stainlex conformance --offline`.
- Nothing that pushes to a git remote is ever served: not `stainlex build --push`, `stainlex build --integrate`, `stainlex adopt --push` or `stainlex adopt --rollback`. `stainlex build --resume` and `stainlex build --config-branch` belong to `stainlex build --integrate`, so they are not served either. Nor is anything that runs until you interrupt it, such as `stainlex lint --watch` and `stainlex preview --watch`.
- With `--allow write`, `init` and `migrate` with `write` can move and remove a project's old config files. They do so only when git can restore every one of them, so commit first; the result holds the commands that undo it. `stainlex init --allow-dirty` and `stainlex migrate --allow-dirty` lift that guard, so they are never served. An import runs none of your repository's git hooks. Git still reads files through the content filters you configured, because Git LFS needs them. A clone never brings a filter with it: it lives in your own git configuration, so someone else's repository cannot set one.
- `stainlex monitor run` is not served, and neither are `stainlex monitor daemon` and `stainlex monitor serve`. A check file can send any environment variable to any address, and an agent can write that file. An agent can write, check and explain monitors. You run them, in a terminal or in CI.
- An agent can never name an environment variable, the address its value is sent to, or a program to run. So `stainlex postman push` reads `POSTMAN_API_KEY` and `stainlex monitor import runscope` reads `RUNSCOPE_ACCESS_TOKEN`, and each calls its vendor's default address. To use others, such as Postman's EU address, run the command yourself.
- `--toolsets` takes `get-started`, `build-and-release`, `migrate`, `test`, `monitor` and `postman`, separated by commas, or `all`.
- It takes no other global flag. A tool call takes its own config, spec, failure threshold and verbosity.
- The session ends when the client closes stdin. Every build still running is killed at once.
- Only MCP messages go to stdout. Faults go to stderr.

## Results

- A result is the command's own `--format json` document, as text and as `structuredContent`. Its exit code is in `_meta`, under `stainlex/exitCode`.
- A call whose command exits with anything but 0 is an error result, and still carries the document.
- A document over 40,000 characters goes to a file. The result names the file and the document's top-level keys. The file is in a private folder of this server, `stainlex-mcp-` and a random ending, in the system's temporary directory. Only your user can open the folder on Linux and macOS.
- Error output that does not fit beside the document in 40,000 characters goes to a file there too.
- The folder is removed when the server ends. A server that is killed outright leaves it behind, and you can delete it.
- Calls run one at a time, in the order they arrive. A cancelled call stops, or never starts.
- An input the tool does not take is an error result. When a wider `--allow` would take it, the message says so, as it does for a tool that is not served.

## Examples

**Serve the default tools**

```sh
$ stainlex mcp
```

**Let the agent write files, in a named directory**

```sh
$ stainlex mcp --cwd sdk --allow write
```

**Serve every command**

```sh
$ stainlex mcp --allow remote --toolsets all
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The client ended the session. |
| 2 | Invalid usage: a `--cwd` that is not a directory, an unknown toolset, or a global flag. |
| 3 | Internal error. The client has to start the server again. |
| 130, 143 | Interrupted. |

## See also

- [`stainlex explain`](explain.md)
- [Global flags](../global-flags.md)
- [Exit codes](../exit-codes.md)
