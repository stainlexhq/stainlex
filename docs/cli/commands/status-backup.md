---
title: stainlex status backup
description: "Copy the database to the store of the backups, now."
order: 31
group: Status
---

# stainlex status backup

<!-- generated:start -->
Copy the database of your status page to the private store that `backupTo` in status.yml names, and check the copy. The server does this by itself every hour in which something changed, so you need it only before you change something on the host.

**Usage**

```sh
stainlex status backup [flags]
```

**Flags**

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- It needs `backupTo` in `status.yml`, and minds no other fault of the file. `--config` names the file. A folder in `backupTo` is relative to the file; a folder on the same disk is lost with it, so name an object store.
- **`status serve` makes the backups by itself:** one when it starts and finds none, one in every hour in which something changed, and one a day in any case. Home shows when the last one was made. When a backup fails, the server tries again every ten minutes, and tells your `teamAlerts` once. When the last good one is over a day old, the log says `Status/BackupMissing`.
- Without `backupTo` there are no backups, and Home says so for as long as it is empty.
- The copy is of one moment, also beside a running server. SQLite checks the whole copy before it is sent, and the backup counts only when the store lists every byte of it.
- The store keeps the newest backup of each of the last 24 hours that have one, and of each of the last 14 days. This command and the server delete the others, and never a file that they did not name.
- The name of a backup is the page's id and its time in UTC, such as `k3j9x2m1q8zp/2026-12-29T14-05-33Z.sqlite`. Two pages can share a store.
- The copy is made beside the database, so the disk needs as much free space again, and is sent in pieces of 8 MB, so a large database needs no more memory. A process that is killed meanwhile leaves its copy behind; the next backup after an hour deletes it. At S3, let a rule of the bucket end incomplete multipart uploads.
- It never makes a database, and it needs Node.js 24.15 or newer.

## Who may read a backup

A backup is the whole database: the names and email addresses of your team, the addresses of your subscribers, drafts that readers never saw, and the hashes of sessions and API keys. Whoever can read it can read all of that.

- **Use a store of its own, never the public one.** The server refuses a `backupTo` inside `publishTo`.
- **Give it a key of its own:** `STAINLEX_STATUS_BACKUP_S3_ENDPOINT`, `STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID` and `STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY`. Let that key reach nothing else, and let only the people who may see the whole admin read the store.
- The key needs to list and to write. It may delete, so that old backups go. When it may not, whoever takes over the server cannot delete your backups either; the server then says so in the log after each backup, and a rule of the store has to delete the old ones.
- Switch on encryption and block public access in the store.

## Bring one back

[`status restore`](status-restore.md) puts a backup in the place of the database. Try it once on another host, before you need it.

## Examples

Make a backup before you change something on the host:

```sh
$ docker compose exec status stainlex status backup
The backup is k3j9x2m1q8zp/2026-12-29T14-05-33Z.sqlite in s3://acme-private/status.
Backups of this page in the store: 36.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The backup is in the store, and whole. |
| 1 | No backup was made: the database or the store cannot be used, or there is no page yet. |
| 2 | Invalid usage: no `status.yml`, or one without `backupTo`. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, storeAddress, key, madeAt, sizeBytes, keptCount, deletedCount, undeletedCount}`. `undeletedCount` is the number of old backups that the store did not let be deleted. There is no published schema.

## See also

- [`stainlex status`](status.md)
- [`stainlex status export`](status-export.md)
- [`stainlex status restore`](status-restore.md)
- [`stainlex status serve`](status-serve.md)
