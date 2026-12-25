---
title: stainlex monitor import
description: "Convert Runscope tests to check files, never over a file."
order: 3
group: Monitor
---

# stainlex monitor import

<!-- generated:start -->
Convert Runscope tests to check files. It is a group with one subcommand, `monitor import runscope`. It never overwrites a file.

**Usage**

```sh
stainlex monitor import <command>
```

**Subcommands**

- [`stainlex monitor import runscope`](monitor-import-runscope.md): Convert Runscope export files, or a bucket pulled through its API.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- Requires the subcommand `runscope`. Nothing else is registered under `monitor import`.

## Examples

```sh
$ stainlex monitor import --help
Usage: stainlex monitor import [options] [command]

Convert Runscope tests to check files, never over a file.

Options:
  -h, --help                     display help for command

Commands:
  runscope [options] [files...]  Convert Runscope export files, or a bucket
                                 pulled through its API.
  help [command]                 display help for command
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The help text was printed. |

Every other code comes from [`monitor import runscope`](monitor-import-runscope.md).

## See also

- [`monitor import runscope`](monitor-import-runscope.md)
- [Migrate Runscope tests to stainlex monitor](../quickstarts/migrate-from-runscope.md)
