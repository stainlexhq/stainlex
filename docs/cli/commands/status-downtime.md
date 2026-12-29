---
title: stainlex status downtime
description: "Plan downtime, move it, start it and end it."
order: 15
group: Status
---

# stainlex status downtime

<!-- generated:start -->
Plan downtime on your status page, move it, start it and end it. The commands work through your admin, with an API key. While it is down, add `--without-admin`: they then write straight to the store of the page.

**Usage**

```sh
stainlex status downtime <command>
```

**Subcommands**

- [`stainlex status downtime add`](status-downtime-add.md): Plan downtime.
- [`stainlex status downtime change`](status-downtime-change.md): Move a downtime, or make it longer or shorter.
- [`stainlex status downtime start`](status-downtime-start.md): Start a planned downtime now.
- [`stainlex status downtime finish`](status-downtime-finish.md): Finish a downtime that is running.
- [`stainlex status downtime cancel`](status-downtime-cancel.md): Call a downtime off.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- The subcommands work through your admin, with an API key in `STAINLEX_STATUS_TOKEN`. While it is down, add `--without-admin`: they then write to the page's store directly.
- While the admin is down, no downtime starts or ends by itself. Start and finish it with these commands.

## Examples

Call off what was planned for tonight, on any computer with the key of the store:

```sh
$ stainlex status downtime cancel --without-admin --store s3://acme-status
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The help text was printed. |
| 2 | Invalid usage. |

Every other code comes from the subcommands.

## See also

- [`stainlex status downtime add`](status-downtime-add.md)
- [`stainlex status downtime change`](status-downtime-change.md)
- [`stainlex status downtime start`](status-downtime-start.md)
- [`stainlex status downtime finish`](status-downtime-finish.md)
- [`stainlex status downtime cancel`](status-downtime-cancel.md)
- [`stainlex status incident`](status-incident.md)
