---
title: stainlex status incident list
description: "List the incidents that are open or recent."
order: 9
group: Status
---

# stainlex status incident list

<!-- generated:start -->
List the incidents on your status page: those that are open, those of the last 90 days and the newest ones before, with their ids.

**Usage**

```sh
stainlex status incident list [flags]
```

**Flags**

- `--admin <url>`

  the admin, in place of adminUrl of status.yml; the API key is in STAINLEX_STATUS_TOKEN

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- It works only through your admin: `--admin`, or `adminUrl` of `status.yml`. The key is an API key with the scope `read`, in `STAINLEX_STATUS_TOKEN` and never in an argument.
- It lists the incidents that are open, those of the last 90 days and at least the newest ones before. Older ones are in the history of the page.
- Drafts are not among them: see [`status draft list`](status-draft-list.md).

## Examples

```sh
$ stainlex status incident list
k3v9x2m7q1ab  Card payments fail: Investigating, since 2026-12-29 14:05 UTC
b8d2m5t1w9zc  Exports are late: Resolved, 2026-12-20 09:10 UTC to 2026-12-20 11:40 UTC
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The list was printed. |
| 1 | The admin does not answer, or refuses the call. |
| 2 | Invalid usage: an argument, an option, the key or the address of the admin does not fit. Nothing was changed. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, adminAddress, incidents}`. An incident has the keys it has in the public `site/<hash>.json`. When the command does not do it, the document is `{schemaVersion, error}`. There is no published schema.

## See also

- [`stainlex status incident show`](status-incident-show.md)
- [`stainlex status incident update`](status-incident-update.md)
- [`stainlex status incident resolve`](status-incident-resolve.md)
