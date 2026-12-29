---
title: stainlex status component set
description: "Set the status of a component, without an incident."
order: 17
group: Status
---

# stainlex status component set

<!-- generated:start -->
Set the status of a component on your status page without an incident. Readers get no text with it, so use `status incident open` to tell them what is wrong.

**Usage**

```sh
stainlex status component set <name> <status> [flags]
```

**Arguments**

- `name`: its name in any case, such as payments-api for "Payments API", or its id
- `status`: operational, under_maintenance, degraded_performance, partial_outage or major_outage; the beginning is enough

**Flags**

- `--without-admin`

  write to the page's store directly, while the admin is down; needs only the store's key

- `--store <store>`

  with --without-admin: the store, in place of publishTo of status.yml

- `--dry-run`

  show what readers would see, and write nothing

- `--drill`

  rehearse --without-admin: all of it but the change; leaves only the time of the drill in the store

- `--tell <whom>`

  whom to email; needs the admin

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it writes with the key of the store. Run it in a terminal.
<!-- generated:end -->

## Rules

- For now it needs `--without-admin`. It then writes to the page's store directly, and needs only the store's address and key. No server, database, sign-in or other setting is used.
- The store is `--store`, or `publishTo` of `status.yml`. The command reads nothing else in that file, so no other fault in it can stop you. The key is in the [`STAINLEX_STATUS_S3_*` variables](status-init.md) or the standard AWS ones.
- `gs://` opens only on Google's own machines, so not from a laptop.
- Everything it writes is public. Nobody is emailed, and `--tell` is refused.
- When the admin is back, it takes the change in by itself, once. Do not make it there a second time.
- `--dry-run` shows what readers would see, and writes nothing.
- `--drill` also lists the files it would write. It leaves one file in the store, `drill.json`, with only the time and the version of stainlex. So it shows that your key may write, and it fails when the key may not. No page shows that file.
- A store that does not answer is reported after about ten seconds. A slow connection has all the time it needs.
- Readers get no text with it. To tell them what is wrong, use [`status incident open`](status-incident-open.md).
- It takes the name in any case, such as `payments-api` for "Payments API", or the id. Of the status the beginning is enough, such as `major`.
- The page shows the worst of this status and what open incidents say. The command tells you when it still shows something else.

## Examples

```sh
$ stainlex status component set payments-api degraded --without-admin
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Readers see the change. With `--dry-run` and `--drill`, what they would see was printed. |
| 1 | The change does not fit the page, or the store cannot be used. When the change is on record all the same, the command says so and names the command that shows it. Do not make the change a second time then. |
| 2 | Invalid usage: an argument, an option, `status.yml` or the address of the store does not fit. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, storeAddress, isRecorded, isPublished, result, publicAddress, change, readBack, event, components, overallStatus, notes, plannedKeys, drill, waitingFileIds, error, diagnostics}`. `change` is the file that is on record. `event` and `components` are as readers see them. `plannedKeys` lists the files that would be written with `--dry-run` or `--drill`, else it is `null`. `drill` is what `--drill` left in the store. `error` says why readers do not see a change that is on record. There is no published schema.

## See also

- [`stainlex status component list`](status-component-list.md)
- [`stainlex status incident open`](status-incident-open.md)
