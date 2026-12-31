---
title: stainlex status
description: "Run a status page on your own host."
order: 1
group: Status
---

# stainlex status

<!-- generated:start -->
Run a status page on your own host. The page is plain files in a store that readers open directly, so it stays up when your product is down.

**Usage**

```sh
stainlex status <command>
```

**Subcommands**

- [`stainlex status init`](status-init.md): Set up a status page in this folder, never over a file.
- [`stainlex status schema`](status-schema.md): Print the JSON schema of status.yml.
- [`stainlex status serve`](status-serve.md): Run the admin and publish the page, until stopped.
- [`stainlex status doctor`](status-doctor.md): Say what is wrong with your page, and what to do.
- [`stainlex status incident`](status-incident.md): Put an incident on the page, update it and resolve it.
- [`stainlex status draft`](status-draft.md): List the drafts of incidents, and publish or dismiss them.
- [`stainlex status downtime`](status-downtime.md): Plan downtime, move it, start it and end it.
- [`stainlex status component`](status-component.md): List the components of the page, and set the status of one.
- [`stainlex status hub`](status-hub.md): List other status pages on yours, add them and remove them.
- [`stainlex status publish`](status-publish.md): Publish the page once, also to another store.
- [`stainlex status preview`](status-preview.md): Write the whole page to a folder, and publish nothing.
- [`stainlex status backup`](status-backup.md): Copy the database to the store of the backups, now.
- [`stainlex status restore`](status-restore.md): Put a backup in the place of the database.
- [`stainlex status import`](status-import.md): Import a status page from another product.
- [`stainlex status subscribers`](status-subscribers.md): Export or import the subscribers, or delete one.
- [`stainlex status export`](status-export.md): Print everything as JSON, without secrets.
- [`stainlex status sign-in-link`](status-sign-in-link.md): Print a link that signs one person in to the admin.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- The settings of your host are in one file, `status.yml`. [`status init`](status-init.md) writes it, and [`status schema`](status-schema.md) prints its schema.
- [`status serve`](status-serve.md) is the server: it runs the admin and publishes the page.
- [`status doctor`](status-doctor.md) says what is wrong and what to do, also when the server is down.
- [`status preview`](status-preview.md) writes the page to a folder to look at, and [`status publish`](status-publish.md) publishes it once, also to another store.
- [`status subscribers`](status-subscribers.md) exports whoever gets status updates, and deletes one of them.
- [`status export`](status-export.md) prints everything as JSON, without secrets.
- [`status incident`](status-incident.md), [`status downtime`](status-downtime.md) and [`status component`](status-component.md) change the page. They work through the admin, with an API key. With `--without-admin` they write to the page's store directly, also while the admin is down.
- [`status draft`](status-draft.md) lists what your checks prepared, and publishes or dismisses it.
- [`status backup`](status-backup.md) copies the database to a private store, as the server does by itself, and [`status restore`](status-restore.md) puts one of the copies in the place of the database.

## Examples

Try it on a laptop, in an empty folder:

```sh
$ stainlex status init --store ./page
```

Save the schema for your editor:

```sh
$ stainlex status schema > status.schema.json
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Success. |
| 2 | Invalid usage. |

## See also

- [`stainlex status backup`](status-backup.md)
- [`stainlex status doctor`](status-doctor.md)
- [`stainlex status component`](status-component.md)
- [`stainlex status downtime`](status-downtime.md)
- [`stainlex status export`](status-export.md)
- [`stainlex status incident`](status-incident.md)
- [`stainlex status init`](status-init.md)
- [`stainlex status preview`](status-preview.md)
- [`stainlex status publish`](status-publish.md)
- [`stainlex status restore`](status-restore.md)
- [`stainlex status schema`](status-schema.md)
- [`stainlex status serve`](status-serve.md)
- [`stainlex status sign-in-link`](status-sign-in-link.md)
