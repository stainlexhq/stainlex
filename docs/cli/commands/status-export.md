---
title: stainlex status export
description: "Print everything as JSON, without secrets."
order: 33
group: Status
---

# stainlex status export

<!-- generated:start -->
Print everything your status page holds as one JSON document: the page, its components, every incident and downtime, the people, the subscribers, and the change log. It holds no secret, no hash and no session.

**Usage**

```sh
stainlex status export [flags]
```

**Flags**

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

- `--without-subscribers`

  leave out who gets mail, and what was sent to each

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it prints the names and email addresses of your team and of your subscribers. Run it on the host.
<!-- generated:end -->

## Rules

- It prints one JSON document to stdout, also without `--format json`. Send it to a file to keep it.
- Every table is in it: the page and its settings, components and groups with their status history, incidents and downtime with every update, drafts and notes, templates, people, API keys, subscribers and what was sent to them, what the monitor said, and the whole change log.
- It leaves out whatever lets somebody in, and every hash: sessions, sign-ins under way, the hash of each API key, the page's key for hashing addresses, the link and the hash of each subscriber, the hashes of those who left, and the counts of requests. You cannot sign in or call the API with what is in it.
- It holds the names and email addresses of your team, the addresses of your subscribers, and drafts that readers never saw. Keep the file as you keep other personal data.
- `--without-subscribers` leaves out the subscribers, the components they chose and what was sent to each. What was sent stays, with its counts and without an address.
- It is of one moment, also beside `status serve`. The same database gives the same bytes.
- It is not a backup, because no command reads it back. [`status backup`](status-backup.md) makes one.
- Images are in the store of `publishTo`, and the document holds their keys.
- It reads only the database, and no `status.yml`. It never makes a database, and it needs Node.js 24.15 or newer.

## Examples

Take everything out:

```sh
$ docker compose exec status stainlex status export > status-export.json
```

List the names of all incidents with `jq`:

```sh
$ stainlex status export --state ./status.sqlite | jq -r '.tables.incident[].name'
Some card payments are failing
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The document was printed. |
| 1 | The database cannot be used, or Node.js is too old. |
| 2 | Invalid usage. |
| 3 | An internal fault in stainlex. |

## JSON output

The document is `{schemaVersion, tables}`. `tables` holds the rows of each table by its name, each row an object with its columns. Times are milliseconds since 1970 in UTC, and a yes or no is 1 or 0. A column whose name ends in `Json` holds the JSON itself, not a text. There is no published schema.

## See also

- [`stainlex status`](status.md)
- [`stainlex status backup`](status-backup.md)
- [`stainlex status publish`](status-publish.md)
