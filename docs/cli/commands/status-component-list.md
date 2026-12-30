---
title: stainlex status component list
description: "List the components with what they show."
order: 22
group: Status
---

# stainlex status component list

<!-- generated:start -->
List the components of your status page with what they show now. The names are what the other commands take.

**Usage**

```sh
stainlex status component list [flags]
```

**Flags**

- `--admin <url>`

  the admin, in place of adminUrl of status.yml; the API key is in STAINLEX_STATUS_TOKEN

- `--without-admin`

  write to the page's store directly, while the admin is down; needs only the store's key

- `--store <store>`

  with --without-admin: the store, in place of publishTo of status.yml

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- It works through your admin: `--admin`, or `adminUrl` of `status.yml`. The key is an API key with the scope `read`, in `STAINLEX_STATUS_TOKEN` and never in an argument. An owner makes one in the admin, under People. Use an `https` address, because the key goes with every call; over `http` to another computer a warning on stderr says so.
- **When the admin does not answer,** the command prints the same line with `--without-admin`, ready to paste into a Unix shell or PowerShell. It tries three times, for about 20 seconds at most.
- With `--without-admin` it reads the page's store directly, and needs only the store's address and key.
- That store is `--store`, or `publishTo` of `status.yml`. The command reads nothing else in that file.
- It shows the page with every change on record, also one that is not published yet. It writes nothing.

## Examples

```sh
$ stainlex status component list
Payments API: Major outage
Webhooks: Operational
The whole page: Partial System Outage
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The list was printed. |
| 1 | The admin does not answer or refuses the call, or the store cannot be read or holds no page. |
| 2 | Invalid usage: an argument, an option, `status.yml` or the address of the store does not fit. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, storeAddress, adminAddress, overallStatus, components}`. A component has its `id`, `name`, `groupId`, `shownStatus`, `ownStatus` and uptime, as in the public `site/<hash>.json`. With the admin `storeAddress` is `null` and `adminAddress` is set. When the command does not do it, the document is `{schemaVersion, error}`, and `error` has `code`, `message`, `exitCode` and `commandLines`: the line to run without the admin, as `unixShell` and `powerShell`, else `null`. There is no published schema.

## See also

- [`stainlex status component set`](status-component-set.md)
- [`stainlex status incident open`](status-incident-open.md)
