---
title: stainlex status publish
description: "Publish the page once, also to another store."
order: 29
group: Status
---

# stainlex status publish

<!-- generated:start -->
Publish your status page once from its database. The server does this by itself, so you need it only while the server is stopped, or to move the page: `--to` publishes the whole page to another store, with its old pages and images. With `--without-admin` it needs neither the database nor the host.

**Usage**

```sh
stainlex status publish [flags]
```

**Flags**

- `--to <store>`

  another store than publishTo: s3://bucket, gs://bucket or a folder

- `--allow-older`

  with --to: publish also when the page of today cannot be read, so that nobody can tell whether this database is older

- `--dry-run`

  list what would change in the store, and write nothing

- `--plain`

  leave out your own CSS, header and footer, when they hide the news

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

- `--without-admin`

  write to the page's store directly, while the admin is down; needs only the store's key

- `--store <store>`

  with --without-admin: the store, in place of publishTo of status.yml

- `--drill`

  rehearse --without-admin: as --dry-run; leaves only the time of the drill in the store

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- Without `--without-admin` it publishes from the database, so run it on the host. It never makes a database, and it does not need the admin to run.
- It needs `publicUrl` and `publishTo` in `status.yml`, with `--to` only `publicUrl`. With `--without-admin --to` one of the two is enough. Other faults in the file do not stop it. `--config` names the file. A folder in `publishTo` is relative to the file, one in `--to` to where you run the command.
- It never publishes beside `status serve`, which publishes every change by itself. When the server is publishing at that moment, the command writes nothing, says who holds the lease, and exits with 1. Try again in a minute.
- `--dry-run` lists each file it would write or delete, and writes nothing, neither to the store nor to the database.
- `--plain` publishes the page with our look, without your own CSS, header and footer. Use it when a style hides the news. It deletes nothing: while the server runs, its next publish within a minute brings them back, so clear the fields under Look and settings in the admin too. When you cannot sign in, stop the server first. It works with `--without-admin` too: they then stay out, also after your next change with `--without-admin`, until the admin publishes again.
- `--to` opens the new store with the `STAINLEX_STATUS_S3_*` variables. Set them to the new store's key for this one command. It tests first that the store keeps the conditions of a write.
- `--to` refuses an old copy of the database: one that lacks changes which readers have. Run [`status restore`](status-restore.md) on it first. It also refuses a restored database until an owner has looked at it in the admin.
- When the page of today can be read neither at `publicUrl` nor in its old store, nobody can tell whether the database is an old copy, and `--to` refuses too. Add `--allow-older` if you know that it is the newest one, or that its page is better than none.
- Changes that were made with `--without-admin` are taken into the database, those in the new store and those on record in the old one. When the old store cannot be read, a warning says so: look into its folder `emergency/` when it answers again. `--dry-run` takes nothing in.
- `--to` draws all pages the database knows. It copies the rest from `publicUrl`, which needs no key: your logo and icon, and old pages of incidents that the database does not know. It never copies the page of an incident that was deleted.
- When a file cannot be copied, the page is published all the same, and `Status/OldPagesMissing` says how many are missing. Run the command again when `publicUrl` answers.
- `--without-admin` publishes with the key of the store alone, from any computer. It needs neither the database nor the host. It puts on the page the changes on record that the page lacks, for example after a lost connection. The store is `--store`, or `publishTo` of `status.yml`.
- `--without-admin --to` moves the page while the admin is down. It copies the page from the old store, `publishTo` of `status.yml`, or from `publicUrl`, whichever answers. A place that does not answer is a warning.
- Changes that are on record in the old store are taken along, also those that readers do not see yet. When the old store cannot be read, a warning says so. Then run `publish --without-admin` with `--store` and the key of the old store as soon as it answers, and the move once more.
- When neither place answers, there is nothing to copy. Publish from the database or a backup of it then: `publish --to` with `--state`, without `--without-admin`.
- `--drill` with `--without-admin` is as `--dry-run`, but leaves `drill.json` in the store, with only the time and the version of stainlex. So it shows that your key may write.
- `--to` changes neither the page's own store nor `status.yml`, and the server goes on with the store it has.

## Examples

See what a publish would change:

```sh
$ docker compose exec status stainlex status publish --dry-run
Would write api/v2/summary.json
Would write index.html
Would write live.json
Would write publish.json
Nothing was written to s3://acme-status.
```

Move the page to another store while the old one is down:

```sh
$ stainlex status publish --to s3://acme-status-2 --state ./status.sqlite
The page is published to s3://acme-status-2. 3 old pages and images were copied.
Now let https://status.example.com show that store, set publishTo in status.yml to it, and start the server again.
```

Show a change that is on record after the connection broke, on any computer:

```sh
$ stainlex status publish --without-admin --store s3://acme-status
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The page is published, or was already. With `--dry-run`, the list was printed. Files that could not be copied are a warning. |
| 1 | The page was not published: somebody else was publishing, the store or the database cannot be used, or there is no page yet. |
| 2 | Invalid usage: `status.yml` or the address of the store does not fit. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, storeAddress, result, serial, copiedCount, missingKeys, plannedChanges, diagnostics}`. `result` is `published`, `unchanged` or `overtaken`. With `--dry-run` it is what would come of it, and `plannedChanges` holds `{writtenKeys, deletedKeys}`. Without it, `plannedChanges` is `null`. With `--without-admin` it also has `copiedFrom`, `drill`, `publicAddress`, `overallStatus` and `waitingFileIds`, the changes on record that do not fit the page. There is no published schema.

## See also

- [`stainlex status`](status.md)
- [`stainlex status preview`](status-preview.md)
- [`stainlex status serve`](status-serve.md)
