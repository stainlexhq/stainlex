---
title: stainlex status incident update
description: "Add an update to an incident."
order: 7
group: Status
---

# stainlex status incident update

<!-- generated:start -->
Add an update to an incident on your status page. Give a text, a new state, a new status of a component, or all of them.

**Usage**

```sh
stainlex status incident update [id] [flags]
```

**Arguments**

- `id`: its id or the address of its page; not needed while only one is open

**Flags**

- `--component <name=status>`

  a component and its status, such as "Payments API=major outage"; repeat it for more

- `--message <text>`

  what readers should know, in Markdown (default: a usual sentence)

- `--state <state>`

  investigating, identified or monitoring (default: as it is)

- `--admin <url>`

  the admin, in place of adminUrl of status.yml; the API key is in STAINLEX_STATUS_TOKEN

- `--without-admin`

  write to the page's store directly, while the admin is down; needs only the store's key

- `--store <store>`

  with --without-admin: the store, in place of publishTo of status.yml

- `--dry-run`

  show what readers would see, and write nothing

- `--drill`

  rehearse --without-admin: all of it but the change; leaves only the time of the drill in the store

- `--tell <whom>`

  whom to email: everyone or none; needs the admin

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because with --without-admin it writes with the key of the store. Run it in a terminal.
<!-- generated:end -->

## Rules

- It works through your admin: `--admin`, or `adminUrl` of `status.yml`. The key is an API key with the scope `write`, in `STAINLEX_STATUS_TOKEN` and never in an argument. An owner makes one in the admin, under People. Use an `https` address, because the key goes with every call; over `http` to another computer a warning on stderr says so.
- **When the admin does not answer,** the command prints the same line with `--without-admin`, ready to paste into a Unix shell or PowerShell. It tries three times, for about 20 seconds at most. A change has one id, however often it is sent, so a retry never makes it twice.
- With `--without-admin` it writes to the page's store directly, and needs only the store's address and key. No server, database, sign-in or other setting is used.
- That store is `--store`, or `publishTo` of `status.yml`. The command reads nothing else in that file, so no other fault in it can stop you. The key is in the [`STAINLEX_STATUS_S3_*` variables](status-init.md) or the standard AWS ones.
- `gs://` opens only on Google's own machines, so not from a laptop.
- Without the admin everything it writes is public, nobody is emailed, and `--tell` is refused.
- When the admin is back, it takes a change that was made without it in by itself, once. Do not make it there a second time.
- `--dry-run` shows what readers would see, and writes nothing.
- `--drill` goes with `--without-admin` only. It also lists the files that would be written. It leaves one file in the store, `drill.json`, with only the time and the version of stainlex. So it shows that your key may write, and it fails when the key may not. No page shows that file.
- A store that does not answer is reported after about ten seconds. A slow connection has all the time it needs.
- Name the incident by its id or by the address of its page. While only one is open, you can leave it out. Otherwise the command lists the open ones.
- Give at least one of `--message`, `--state` and `--component`. Without `--message` readers get the usual sentence of the state.
- `--component` works as in [`status incident open`](status-incident-open.md).
- The impact follows from the components. The page does not tell whether somebody set it by hand. If so, the admin brings that impact back.

## Examples

```sh
$ stainlex status incident update k3v9x2m7q1ab --state identified --message "Our bank is down. We are switching to another one." --without-admin
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The admin has the change; without the admin, readers see it. With `--dry-run` and `--drill`, what they would see was printed. |
| 1 | The admin does not answer or refuses the change, the change does not fit the page, or the store cannot be used. When the change is on record all the same, the command says so and names the command that shows it. Do not make the change a second time then. |
| 2 | Invalid usage: an argument, an option, `status.yml` or the address of the store does not fit. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, storeAddress, adminAddress, isRecorded, isPublished, result, publicAddress, change, readBack, event, components, overallStatus, notes, plannedKeys, drill, waitingFileIds, error, diagnostics}`. `change` is the file that is on record. `event` and `components` are as readers see them. `plannedKeys` lists the files that would be written with `--dry-run` or `--drill`, else it is `null`. `drill` is what `--drill` left in the store. `error` says why readers do not see a change that is on record. With the admin `storeAddress` is `null` and `adminAddress` is set, `isPublished` is `false`, because the admin publishes a moment later, and `plannedKeys` is empty with `--dry-run`. When the command does not do it, the document is `{schemaVersion, error}`, and `error` has `code`, `message`, `exitCode` and `commandLines`: the line to run without the admin, as `unixShell` and `powerShell`, else `null`. There is no published schema.

## See also

- [`stainlex status incident open`](status-incident-open.md)
- [`stainlex status incident resolve`](status-incident-resolve.md)
