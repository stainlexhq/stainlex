---
title: stainlex status hub list
description: "List the status pages of the hub with their states."
order: 25
group: Status
---

# stainlex status hub list

<!-- generated:start -->
List the status pages of the hub in their order, with what readers see of each. The ids are what `status hub remove` takes.

**Usage**

```sh
stainlex status hub list [flags]
```

**Flags**

- `--admin <url>`

  the admin, in place of adminUrl of status.yml; the API key is in STAINLEX_STATUS_TOKEN

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- It works through your admin: `--admin`, or `adminUrl` of `status.yml`. The key is an API key with the scope `read`, in `STAINLEX_STATUS_TOKEN` and never in an argument. An owner makes one in the admin, under People and keys. Use an `https` address, because the key goes with every call; over `http` to another computer a warning on stderr says so.
- It works only through the admin. While that is down, wait: the page itself is not affected.
- The states are what readers see. **No information** means that a page has given no state for five minutes, and **Link only** that its state is not read.

## Examples

```sh
$ stainlex status hub list
x2k9v4m7q1ab  Larkmoor Payouts: Operational
  https://payouts-status.larkmoor.example, in Move money
r5n1y8p2f7gh  Tidewater Cloud: Link only
  https://health.tidewater.example
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The list was printed. |
| 1 | The admin does not answer or refuses the call. |
| 2 | Invalid usage: an option, `status.yml` or the address of the admin does not fit. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, adminAddress, linkedPages}`. A page has its `id`, `name`, `url`, `group`, `position`, `is_read`, `status`, `since`, `problem` and times, as in [the API](../guides/status-page-api.md#status-hub). `status` is `null` for a link, and `problem` says why the last read gave no state. When the command does not do it, the document is `{schemaVersion, error}`, and `error` has `code`, `message`, `exitCode` and `commandLines`, which is `null` here. There is no published schema.

## See also

- [`stainlex status hub add`](status-hub-add.md)
- [`stainlex status hub remove`](status-hub-remove.md)
- [List other status pages on yours](../guides/status-page-hub.md)
