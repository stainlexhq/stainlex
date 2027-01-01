---
title: stainlex status draft publish
description: "Publish a draft as an incident."
order: 13
group: Status
---

# stainlex status draft publish

<!-- generated:start -->
Publish a draft as an incident on your status page. Without --message readers get the text of the draft.

**Usage**

```sh
stainlex status draft publish [id] [flags]
```

**Arguments**

- `id`: its id; not needed while only one is waiting

**Flags**

- `--component <name=status>`

  a component and its status, such as "Payments API=major outage"; repeat it for more

- `--message <text>`

  what readers should know, in Markdown (default: the draft's)

- `--state <state>`

  investigating, identified or monitoring (default: `investigating`)

- `--dry-run`

  show the draft and what would be sent, and change nothing

- `--tell <whom>`

  whom to email: everyone or none

- `--admin <url>`

  the admin, in place of adminUrl of status.yml; the API key is in STAINLEX_STATUS_TOKEN

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- It works only through your admin: `--admin`, or `adminUrl` of `status.yml`. The key is an API key with the scope `write`, in `STAINLEX_STATUS_TOKEN` and never in an argument.
- Without an id it publishes the only draft that is waiting.
- Without `--message` readers get the text of the draft. `--state` and `--component` are those of [`status incident update`](status-incident-update.md).
- `--tell none` emails nobody. Nobody is emailed until a [test email](../guides/status-page-email.md) has passed.
- It never asks. `--dry-run` shows the draft and what would be sent.
- A retry never publishes twice.

## Examples

```sh
$ stainlex status draft publish --component payments-api=major
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The draft is an incident now. With `--dry-run`, it was printed. |
| 1 | The admin does not answer, or refuses the call. |
| 2 | Invalid usage: an argument, an option, the key or the address of the admin does not fit. Nothing was changed. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, adminAddress, isRecorded, publicAddress, incident, sent}`. `incident` has the keys the API gives it, and `sent` is what was sent, or would be. When the command does not do it, the document is `{schemaVersion, error}`. There is no published schema.

## See also

- [`stainlex status draft list`](status-draft-list.md)
- [`stainlex status draft dismiss`](status-draft-dismiss.md)
- [`stainlex status incident update`](status-incident-update.md)
