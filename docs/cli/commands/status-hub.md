---
title: stainlex status hub
description: "List other status pages on yours, add them and remove them."
order: 24
group: Status
---

# stainlex status hub

<!-- generated:start -->
List other status pages on yours, each with its state: those of your products, or of the services you depend on. Your admin reads each of them once a minute.

**Usage**

```sh
stainlex status hub <command>
```

**Subcommands**

- [`stainlex status hub list`](status-hub-list.md): List the status pages of the hub with their states.
- [`stainlex status hub add`](status-hub-add.md): Add status pages to the hub by their addresses.
- [`stainlex status hub remove`](status-hub-remove.md): Remove a status page from the hub.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- The subcommands work through your admin, with an API key in `STAINLEX_STATUS_TOKEN`. They do not work without it.
- In the admin the same is the screen **Status hub**. The guide [List other status pages on yours](../guides/status-page-hub.md) shows both.

## Examples

```sh
$ stainlex status hub add payouts-status.larkmoor.example --dry-run
Nothing was written. These would be added:
  Larkmoor Payouts: Operational
    https://payouts-status.larkmoor.example
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The help text was printed. |
| 2 | Invalid usage. |

Every other code comes from the subcommands.

## See also

- [`stainlex status hub list`](status-hub-list.md)
- [`stainlex status hub add`](status-hub-add.md)
- [`stainlex status hub remove`](status-hub-remove.md)
- [List other status pages on yours](../guides/status-page-hub.md)
