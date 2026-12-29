---
title: stainlex status component
description: "List the components of the page, and set the status of one."
order: 21
group: Status
---

# stainlex status component

<!-- generated:start -->
List the components of your status page with what they show, and set the status of one. The commands work through your admin, with an API key. While it is down, add `--without-admin`: they then write straight to the store of the page.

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

- The subcommands work through your admin, with an API key in `STAINLEX_STATUS_TOKEN`. While it is down, add `--without-admin`: they then write to the page's store directly.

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
