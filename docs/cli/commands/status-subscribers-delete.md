---
title: stainlex status subscribers delete
description: "Delete one subscriber."
order: 35
group: Status
---

# stainlex status subscribers delete

<!-- generated:start -->
Delete one subscriber with everything about them. Only a code made from the address stays, so that no import brings them back.

**Usage**

```sh
stainlex status subscribers delete <address> [flags]
```

**Arguments**

- `address`: the email address, or the id of the subscriber

**Flags**

- `--dry-run`

  say who would be deleted, and change nothing

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it deletes a person for good. Run it on the host.
<!-- generated:end -->

## Rules

- It deletes the person, what they chose, and every email that waits for them or was sent to them. It cannot be undone.
- Only a keyed hash of the address stays, so that no import brings the person back. They can sign up again themselves.
- Your backups have the person for up to 14 more days.
- The address may be written in capitals or not. With an id, the address need not be in the history of your shell.
- The change log has a line with the id of the subscriber, and never the address. The output has no address either.
- It never makes a database, and it needs Node.js 24.15 or newer.

## Examples

See who it would be, then delete them:

```sh
$ docker compose exec status stainlex status subscribers delete ada@example.com --dry-run
Would delete the subscriber k3v9q2x7m4tb (email, active). Nothing was changed.
$ docker compose exec status stainlex status subscribers delete k3v9q2x7m4tb
Deleted the subscriber k3v9q2x7m4tb. Only a code made from the address is left.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The person was deleted, or with `--dry-run` would be. |
| 1 | The database cannot be used, or Node.js is too old. |
| 2 | Invalid usage, or no subscriber has this address or id. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, isRecorded, subscribers}`. `isRecorded` is `false` with `--dry-run`. Each subscriber has `id`, `channel` and `state`. When the command does not do it, the document is `{schemaVersion, error}`. There is no published schema.

## See also

- [`stainlex status subscribers export`](status-subscribers-export.md)
- [`stainlex status subscribers`](status-subscribers.md)
