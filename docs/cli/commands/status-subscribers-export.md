---
title: stainlex status subscribers export
description: "Print every subscriber as CSV or JSON."
order: 36
group: Status
---

# stainlex status subscribers export

<!-- generated:start -->
Print every subscriber with what they chose, and when and to what they agreed: as CSV, or as JSON with --format json.

**Usage**

```sh
stainlex status subscribers export [flags]
```

**Flags**

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it prints the addresses of your subscribers. Run it on the host.
<!-- generated:end -->

## Rules

- It prints everybody, also those who have not confirmed yet and those whose address refused an email. The column `state` tells them apart: `unconfirmed`, `active`, `quarantined`, or `held` for somebody who waits for a version that has their channel.
- `whole_page` is `yes` for somebody who gets everything, and then `components` is empty. With `no` and no component, nothing is left of what they chose, and they get nothing. Otherwise it has the names of the components they chose, with `; ` between them.
- `confirmed_at`, `consent_source` and `consent_text` are your proof: when, where and to which words the person agreed.
- An address that is not for email, such as a phone number, stands in `other_address`, and `channel` says what it is for.
- A cell that begins with `=`, `+`, `-` or `@` gets an apostrophe before it, so that a spreadsheet shows it as text and does not run it as a formula.
- The links of the subscribers and the hashes of their addresses are left out.
- The file holds personal data. Keep it safe, and delete it when you are done.
- It never makes a database, and it needs Node.js 24.15 or newer.

## Examples

Write everybody into a CSV file:

```sh
$ docker compose exec -T status stainlex status subscribers export > subscribers.csv
```

Count those who get status updates, with `jq`:

```sh
$ stainlex status subscribers export --format json --state ./status.sqlite | jq '[.subscribers[] | select(.state == "active")] | length'
412
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The subscribers were printed. |
| 1 | The database cannot be used, or Node.js is too old. |
| 2 | Invalid usage. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, subscribers}`. Each subscriber has `id`, `channel`, `address`, `state`, `isWholePage`, `componentIds`, `components`, `signedUpAt`, `confirmedAt`, `refusedSince` and `agreed` with `{at, text, source}`. Times are in ISO 8601 and UTC. When the command does not do it, the document is `{schemaVersion, error}`. There is no published schema.

## See also

- [`stainlex status subscribers import`](status-subscribers-import.md), which reads this file
- [`stainlex status subscribers delete`](status-subscribers-delete.md)
- [`stainlex status export`](status-export.md)
