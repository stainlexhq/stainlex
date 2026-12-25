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
<!-- generated:end -->

## Rules

- `--allow read` is the default: it serves the commands and options that change nothing. `write` adds the ones that write files. `remote` adds the ones that use the network, toolchain downloads included.
- Below `remote`, every command that can work offline is forced to: `stainlex build --offline`, `stainlex diff --offline` and `stainlex conformance --offline`.
- Some commands and options are never served: the ones that run until you interrupt them, and `stainlex build --integrate`, `stainlex build --push`, `stainlex build --resume` and `stainlex build --config-branch`.
- `--toolsets` takes `get-started`, `build-and-release`, `migrate`, `test`, `monitor` and `postman`, separated by commas, or `all`.
- It takes no other global flag. A tool call takes its own config, spec, failure threshold and verbosity.
- The session ends when the client closes stdin. Every build still running is killed at once.
- Only MCP messages go to stdout. Faults go to stderr.

## Results

- A result is the command's own `--format json` document, as text and as `structuredContent`. Its exit code is in `_meta`, under `stainlex/exitCode`.
- A call whose command exits with anything but 0 is an error result, and still carries the document.
- A document over 40,000 characters goes to a file in the system's temporary directory. The result names the file and the document's top-level keys.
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
