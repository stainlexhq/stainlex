---
title: stainlex status incident show
description: "Show an incident with its updates."
order: 10
group: Status
---

# stainlex status incident show

<!-- generated:start -->
Show an incident on your status page with its components and all its updates, the newest first.

**Usage**

```sh
stainlex status incident show [id] [flags]
```

**Arguments**

- `id`: its id or the address of its page; not needed while only one is open

**Flags**

- `--admin <url>`

  the admin, in place of adminUrl of status.yml; the API key is in STAINLEX_STATUS_TOKEN

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- It works only through your admin: `--admin`, or `adminUrl` of `status.yml`. The key is an API key with the scope `read`, in `STAINLEX_STATUS_TOKEN` and never in an argument.
- Without an id it shows the only open incident. The address of its page is an id too.
- It knows the incidents that [`status incident list`](status-incident-list.md) lists.

## Examples

```sh
$ stainlex status incident show
Card payments fail: Investigating, since 2026-12-29 14:05 UTC
Its page: https://status.example.com/incidents/k3v9x2m7q1ab
Payments API: Major outage
Impact: Critical
2026-12-29 14:05 UTC  Investigating
  We are looking into this.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The incident was printed. |
| 1 | The admin does not answer, or refuses the call. |
| 2 | Invalid usage: an argument, an option, the key or the address of the admin does not fit. Nothing was changed. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, adminAddress, publicAddress, incident}`. The incident has the keys it has in the public `site/<hash>.json`. When the command does not do it, the document is `{schemaVersion, error}`. There is no published schema.

## See also

- [`stainlex status incident list`](status-incident-list.md)
- [`stainlex status incident update`](status-incident-update.md)
