---
title: stainlex status restore
description: "Put a backup in the place of the database."
order: 32
group: Status
---

# stainlex status restore

<!-- generated:start -->
Put a backup in the place of the database of your status page, while the server is stopped. The backup is checked first, and the database that was there is kept beside it. Until an owner has looked at the page in the admin, the clock and email stay off.

**Usage**

```sh
stainlex status restore <file> [flags]
```

**Arguments**

- `file`: the backup, as a file on this host

**Flags**

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it replaces the database of your status page. Run it on the host.
<!-- generated:end -->

## Rules

- Stop the server first. The command refuses a database that a server, or another command, has open, and changes nothing then.
- `<file>` is a file on this host. Get the backup out of your store with the store's own tool first, with a key that may read it.
- It reads the backup only. It works on a copy beside the database, which takes the place of the database at the very end. So a command that is stopped leaves the old database whole, or the new one.
- It refuses a backup that is damaged, that a newer stainlex wrote, that holds no page, or that is of another page than the database that is there. It upgrades one of an older stainlex.
- The database that was there is kept beside the new one, such as `status.sqlite.before-restore-2026-12-30T09-00-00Z`. Delete it once you are sure: it holds everything the database holds.
- Everybody signs in again, because a session in the backup may have been ended since.
- `<file>` may be the database itself. That is how you say that you copied an old volume by hand.

## What happens to the public page

The page never goes back in time. When the server starts, it first takes back from the public store what the backup does not know: incidents, planned downtime, their updates, components, and the page's name and look. Then it publishes.

**What the page does not show waits for an owner.** Perhaps somebody deleted that incident after the backup, or wrote it while an old copy was in place. While there is any, the server publishes nothing, and Home lists it: delete what should be gone, and press the button for the rest. Until then, [`status publish`](status-publish.md) refuses to publish the page too.

**What was changed in an old copy is not published by itself.** The page went on without that database, so the page wins, and Home lists what somebody wrote there: write again what is still needed.

## What an old database cannot know

A backup is up to an hour old, or as old as the last change. Drafts, people, API keys and notes of the time after it are lost. **Look at People and at the keys:** somebody you removed since then is back, and so is a key that you ended.

**Nobody who left your emails comes back.** Each leaving is noted at once in the store of `backupTo`, as a hash. The server reads these notes when it starts, and no email goes to subscribers before that. So `backupTo` must name the store that the backup is from. Without it nobody can know who left, and Home says so.

**Nobody gets the same email twice.** The backup does not know what the lost server sent after it, so the server leaves out what may have gone out: emails that waited in the backup, the reminder of planned downtime whose hour before came before the restore, and the email about a start or an end that was due before it. The page shows them all the same. If the lost server was off by then, nobody has had that email: post an update if people need to know. People of an imported list are asked to confirm once: the store of `backupTo` has a note of each who was asked, as a hash. Without that store, whoever was still to be asked is not asked any more.

**Until an owner has looked, the clock and email stay off:** planned downtime neither starts nor ends by itself, because it may have been cancelled since. Home says so, and has the button that lets them go on.

## Examples

Bring the page back on a new host, from a backup in S3:

```sh
$ aws s3 cp s3://acme-private/status/k3j9x2m1q8zp/2026-12-29T14-05-33Z.sqlite backup.sqlite
$ docker compose stop status
$ docker compose run --rm -v ./backup.sqlite:/work/backup.sqlite:ro status restore backup.sqlite
The page "Acme status" is restored. Its last change is of 2026-12-29T13:58:10.000Z.
Start the server and sign in: Home says what to look at. Until an owner has done so, the clock and email stay off.
Planned downtime that was published after the backup comes back from the public page with its emails switched off; Home names it.
$ docker compose up -d
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The backup is the database now. |
| 1 | Nothing was changed: the database is in use, or the backup cannot be used. |
| 2 | Invalid usage. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, databasePath, keptPath, pageName, lastChangeAt}`. `keptPath` is `null` when there was no database. `lastChangeAt` is the time of the last change in the backup, or `null` when it has none on record. There is no published schema.

## See also

- [`stainlex status`](status.md)
- [`stainlex status backup`](status-backup.md)
- [`stainlex status serve`](status-serve.md)
