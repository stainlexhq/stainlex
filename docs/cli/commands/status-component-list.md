---
title: stainlex status component list
description: "List the components with what they show."
order: 16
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

- `--without-admin`

  write to the page's store directly, while the admin is down; needs only the store's key

- `--store <store>`

  with --without-admin: the store, in place of publishTo of status.yml

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- For now it needs `--without-admin`. It then reads the page's store directly, and needs only the store's address and key.
- The store is `--store`, or `publishTo` of `status.yml`. The command reads nothing else in that file.
- It shows the page with every change on record, also one that is not published yet. It writes nothing.

## Examples

```sh
$ stainlex status component list --without-admin
Payments API: Major outage
Webhooks: Operational
The whole page: Partial System Outage
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The list was printed. |
| 1 | The store cannot be read, or holds no page. |
| 2 | Invalid usage: an argument, an option, `status.yml` or the address of the store does not fit. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, storeAddress, overallStatus, components}`. A component has its `id`, `name`, `groupId`, `shownStatus`, `ownStatus` and uptime, as in the public `site/<hash>.json`. There is no published schema.

## See also

- [`stainlex status component set`](status-component-set.md)
- [`stainlex status incident open`](status-incident-open.md)
