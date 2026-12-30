---
title: stainlex status draft list
description: "List the drafts that wait for a decision."
order: 12
group: Status
---

# stainlex status draft list

<!-- generated:start -->
List the drafts that wait for a decision, the newest first, 100 at most.

**Usage**

```sh
stainlex status draft list [flags]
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
- It lists the drafts that wait for a decision, and not those that were dismissed or withdrawn.

## Examples

```sh
$ stainlex status draft list
q7n4c1x8r2vd  Payments API is failing
    We are looking into this.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The list was printed. |
| 1 | The admin does not answer, or refuses the call. |
| 2 | Invalid usage: an argument, an option, the key or the address of the admin does not fit. Nothing was changed. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, adminAddress, drafts}`. A draft has the keys the API gives an incident, as `GET /v1/pages/{page_id}/drafts` does. When the command does not do it, the document is `{schemaVersion, error}`. There is no published schema.

## See also

- [`stainlex status draft publish`](status-draft-publish.md)
- [`stainlex status draft dismiss`](status-draft-dismiss.md)
