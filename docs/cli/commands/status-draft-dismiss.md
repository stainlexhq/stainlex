---
title: stainlex status draft dismiss
description: "Dismiss a draft, which readers never see."
order: 14
group: Status
---

# stainlex status draft dismiss

<!-- generated:start -->
Dismiss a draft. Readers never see it, and no new draft comes while the same failure goes on.

**Usage**

```sh
stainlex status draft dismiss [id] [flags]
```

**Arguments**

- `id`: its id; not needed while only one is waiting

**Flags**

- `--dry-run`

  show the draft, and change nothing

- `--admin <url>`

  the admin, in place of adminUrl of status.yml; the API key is in STAINLEX_STATUS_TOKEN

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- It works only through your admin: `--admin`, or `adminUrl` of `status.yml`. The key is an API key with the scope `write`, in `STAINLEX_STATUS_TOKEN` and never in an argument.
- Without an id it dismisses the only draft that is waiting.
- No new draft comes while the same failure goes on.
- It never asks. `--dry-run` shows the draft, and changes nothing.

## Examples

```sh
$ stainlex status draft dismiss q7n4c1x8r2vd
Dismissed. Readers see nothing of it, and no new draft comes while the same failure goes on.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The draft is dismissed. With `--dry-run`, it was printed. |
| 1 | The admin does not answer, or refuses the call. |
| 2 | Invalid usage: an argument, an option, the key or the address of the admin does not fit. Nothing was changed. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, adminAddress, isRecorded, publicAddress, incident, sent}`. `publicAddress` is `null`. When the command does not do it, the document is `{schemaVersion, error}`. There is no published schema.

## See also

- [`stainlex status draft list`](status-draft-list.md)
- [`stainlex status draft publish`](status-draft-publish.md)
