---
title: stainlex workspace
description: "Create or show the workspace file."
order: 3
group: Migrate
---

# stainlex workspace

<!-- generated:start -->
The group for the workspace file, `.stainlex/workspace.json`. `init` writes it and `status` shows what a run in this directory would use. Running it alone prints its help.

**Usage**

```sh
stainlex workspace <command>
```

**Subcommands**

- [`stainlex workspace init`](workspace-init.md): Write .stainlex/workspace.json in the current directory; never overwrites.
- [`stainlex workspace status`](workspace-status.md): Print the workspace a run here would use.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- Takes no flags of its own, only the [global flags](../global-flags.md).

## Examples

**List the subcommands**

```sh
$ stainlex workspace --help
```

```text
Usage: stainlex workspace [options] [command]

Create or show the workspace file.

Options:
  -h, --help      display help for command

Commands:
  init [options]  Write .stainless/workspace.json in the current directory;
                  never overwrites.
…
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The help was printed. |

## See also

- [`stainlex workspace init`](workspace-init.md)
- [`stainlex workspace status`](workspace-status.md)
- [`stainlex init`](init.md)
