---
title: stainlex status component
description: "List the components of the page, and set the status of one."
order: 15
group: Status
---

# stainlex status component

<!-- generated:start -->
List the components of your status page with what they show, and set the status of one. For now this works only with `--without-admin`: straight to the store of the page, also while your admin is down.

**Usage**

```sh
stainlex status component <command>
```

**Subcommands**

- [`stainlex status component list`](status-component-list.md): List the components with what they show.
- [`stainlex status component set`](status-component-set.md): Set the status of a component, without an incident.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- For now the subcommands need `--without-admin`: they work on the page's store directly, also while your admin is down.

## Examples

```sh
$ stainlex status component list --without-admin --store s3://acme-status
Payments API: Operational
Webhooks: Operational
The whole page: All Systems Operational
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The help text was printed. |
| 2 | Invalid usage. |

Every other code comes from the subcommands.

## See also

- [`stainlex status component list`](status-component-list.md)
- [`stainlex status component set`](status-component-set.md)
- [`stainlex status incident open`](status-incident-open.md)
