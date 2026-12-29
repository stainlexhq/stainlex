---
title: stainlex status incident
description: "Put an incident on the page, update it and resolve it."
order: 5
group: Status
---

# stainlex status incident

<!-- generated:start -->
Put an incident on your status page, update it and resolve it. For now this works only with `--without-admin`: straight to the store of the page, also while your admin is down.

**Usage**

```sh
stainlex status incident <command>
```

**Subcommands**

- [`stainlex status incident open`](status-incident-open.md): Put a new incident on the page.
- [`stainlex status incident update`](status-incident-update.md): Add an update to an incident.
- [`stainlex status incident resolve`](status-incident-resolve.md): Resolve an incident.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- For now the subcommands need `--without-admin`: they write to the page's store directly, also while your admin is down.
- Every subcommand prints the public address of the incident and the commands to go on with.

## Examples

Your admin is down, and so is your product. On any computer with the key of the store:

```sh
$ stainlex status incident open "Card payments fail" --component "Payments API=major outage" --without-admin --store s3://acme-status
```

Later, while it is the only open incident:

```sh
$ stainlex status incident resolve --without-admin --store s3://acme-status
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The help text was printed. |
| 2 | Invalid usage. |

Every other code comes from the subcommands.

## See also

- [`stainlex status incident open`](status-incident-open.md)
- [`stainlex status incident update`](status-incident-update.md)
- [`stainlex status incident resolve`](status-incident-resolve.md)
- [`stainlex status component`](status-component.md)
- [`stainlex status publish`](status-publish.md)
