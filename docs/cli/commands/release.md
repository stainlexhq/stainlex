---
title: stainlex release
description: "Show the release state of this repository."
order: 4
group: Build and release
---

# stainlex release

<!-- generated:start -->
The group for release commands. It has one subcommand, `status`, which reports the release state of the repository you run it in. Running it alone prints its help.

**Usage**

```sh
stainlex release <command>
```

**Subcommands**

- [`stainlex release status`](release-status.md): Print the next version, the changelog preview and the maturity-ladder position.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- Takes no flags of its own, only the [global flags](../global-flags.md).

## Examples

**List the subcommands**

```sh
$ stainlex release --help
```

```text
Usage: stainlex release [options] [command]

Show the release state of this repository.

Options:
  -h, --help      display help for command

Commands:
  status          Print the next version, the changelog preview and the
                  maturity-ladder position.
  help [command]  display help for command
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The help was printed. |

## See also

- [`stainlex release status`](release-status.md)
- [`stainlex diff`](diff.md)
- [Exit codes](../exit-codes.md)
