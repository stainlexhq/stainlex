---
title: stainlex status subscribers
description: "Export the subscribers, or delete one."
order: 35
group: Status
---

# stainlex status subscribers

<!-- generated:start -->
Export everybody who gets status updates about you, import a list, or delete one of them. Run it on the host.

**Usage**

```sh
stainlex status subscribers <command>
```

**Subcommands**

- [`stainlex status subscribers export`](status-subscribers-export.md): Print every subscriber as CSV or JSON.
- [`stainlex status subscribers import`](status-subscribers-import.md): Import subscribers from a CSV file.
- [`stainlex status subscribers delete`](status-subscribers-delete.md): Delete one subscriber.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- A subscriber is somebody who gets status updates about you. They sign up themselves, on your status page, or come over from another list.
- The subcommands work on the database, also beside `status serve`. They need no key and no `status.yml`.
- An owner can export and delete in the admin too, under **Subscribers**, and can also search there, and put back an address that refused an email.

## Examples

```sh
$ docker compose exec -T status stainlex status subscribers export > subscribers.csv
$ docker compose exec status stainlex status subscribers import /tmp/list.csv --dry-run
$ docker compose exec status stainlex status subscribers delete ada@example.com
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The help text was printed. |
| 2 | Invalid usage. |

Every other code comes from the subcommands.

## See also

- [`stainlex status subscribers export`](status-subscribers-export.md)
- [`stainlex status subscribers import`](status-subscribers-import.md)
- [`stainlex status subscribers delete`](status-subscribers-delete.md)
- [`stainlex status export`](status-export.md)
