---
title: stainlex status downtime add
description: "Plan downtime."
order: 10
group: Status
---

# stainlex status downtime add

<!-- generated:start -->
Plan downtime on your status page. Before it writes anything, the command prints the time on your clock, in UTC and on the clock of the page.

**Usage**

```sh
stainlex status downtime add <title> [flags]
```

**Arguments**

- `title`: what is done, such as "Database upgrade"

**Flags**

- `--start <time>`

  when it starts: 2027-01-10T22:00, "10 Jan 22:00", 22:00 for today, or now; on the page's clock unless it has an offset such as +01:00

  Required

- `--for <length>`

  how long it is, such as 1h or 30 min

  Required

- `--component <name>`

  a component it is about; repeat it for more

- `--message <text>`

  what readers should know, in Markdown (default: a usual sentence)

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
- A time is on the clock of the page unless it has an offset such as `+01:00`. Write `2027-01-10T22:00`, `"10 Jan 22:00"`, `22:00` for today, or `now`. A date with two readings, such as `10/01/2027`, is refused.
- Before it writes anything, the command prints the time on your clock, in UTC and on the clock of the page.
- When the clocks go back, a time can come twice. The command takes the first one and says so. An offset decides for the second.
- Without `--message` readers get "We are doing planned work on Payments API. It may be unavailable during this time." Without `--component` too, write a message.
- A downtime whose start has passed is running at once.
- While the admin is down, the downtime does not start or end by itself. The command prints the lines for it.

## Examples

The page is in New York, and you are in Kolkata:

```sh
$ stainlex status downtime add "Database upgrade" --component payments-api --start 2027-01-10T22:00 --for 1h --without-admin
On your clock (Asia/Kolkata): Monday 11 January 2027, 08:30 to 09:30. 03:00 UTC. 22:00 on Sunday in New York, the page's time.
Published. Readers see it at https://status.example.com/incidents/w8c4n6t0z5de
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

- [`stainlex status downtime change`](status-downtime-change.md)
- [`stainlex status downtime start`](status-downtime-start.md)
- [`stainlex status downtime cancel`](status-downtime-cancel.md)
