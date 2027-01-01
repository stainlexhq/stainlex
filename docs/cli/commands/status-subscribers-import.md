---
title: stainlex status subscribers import
description: "Import subscribers from a CSV file."
order: 37
group: Status
---

# stainlex status subscribers import

<!-- generated:start -->
Import subscribers from a CSV file with the columns email, components, confirmed_at and consent_source. Whoever has no proof that they agreed is asked once by email. Whoever left never comes back.

**Usage**

```sh
stainlex status subscribers import <file> [flags]
```

**Arguments**

- `file`: the CSV file: from this command's export, a spreadsheet or another program

**Flags**

- `--dry-run`

  say what would become of each row, and import nobody

- `--owner <email>`

  the owner who stands for the rows without a proof

- `--consent <words>`

  how these people agreed, in the words of that owner

- `--confirmed-at <day>`

  the day by which all of them had, such as 2024-05-01

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it brings people into the list of your subscribers, and somebody must know that they agreed. Run it on the host.
<!-- generated:end -->

## The file

The first line names the columns. Only `email` is needed:

| Column | What stands in it |
|---|---|
| `email` | the address |
| `components` | the names of the components the person chose, with `; ` between them; empty for the whole page, unless the file has `whole_page` |
| `confirmed_at` | when the person agreed, such as `2024-05-01` or `2024-05-01T10:00:00Z` |
| `consent_source` | where or how they agreed, such as `The form on our website` |

It also reads the other columns of [`status subscribers export`](status-subscribers-export.md): `consent_text`, `state`, `channel`, `other_address`, `signed_up_at` and `whole_page`. It names every column that it does not read.

A comma, a semicolon or a tab may stand between the cells, and the text may be UTF-8 or UTF-16, so a file from Excel can be read as it is. Of the types in Excel's "Save as", take "CSV UTF-8 (Comma delimited)": the plain "CSV" loses letters, and an `.xlsx` is not read.

## Rules

- **Whoever has a proof comes over with it,** and gets the next status update. A proof is both a date and a source.
- **Whoever has none is asked once,** by one email with a link to confirm, and gets nothing else before they say yes. After seven days without an answer they are forgotten, and no later import asks them again.
- **The import itself sends nothing.** The server asks people by itself, up to 100 each minute, once your [test email](../guides/status-page-hosting.md#let-readers-sign-up-for-status-updates) has passed. If that takes more than seven days, import the list again.
- **Whoever left, or was deleted here, never comes back,** whatever the list says. They can sign up again themselves.
- **Whoever left Statuspage stays out too,** once you have imported your page from there: whoever only a list brought is then taken out, unless they confirmed here themselves.
- **Whoever is here already stays as they are.** The same list a second time changes nothing.
- **For a list you can vouch for,** such as your own staff, an owner stands for all rows without a proof: `--owner`, `--consent` and `--confirmed-at` belong together. The words and the id of the owner are kept as the proof. A row whose `state` is `unconfirmed` is asked all the same.
- **Nobody hears of more than they chose.** In a file with the column `whole_page`, as our own export has it, `yes` and `no` decide. `no` without a component is somebody whose choice is gone: they come over and get nothing until they choose anew on your page.
- **A row that cannot be read stays behind,** and the output names its line. A date such as `05/01/2024` is one of them, since it means two days. The other rows come over.
- The change log has a line with how many came over, and no address. The output has no address either.
- The file can have 32 MB. It holds personal data: delete it when you are done.
- This is no legal advice. Whether an old list may be used at all depends on how these people agreed.

## Examples

See what would become of a list, then import it:

```sh
$ docker compose cp list.csv status:/tmp/list.csv
$ docker compose exec status stainlex status subscribers import /tmp/list.csv --dry-run
Would come over:
  120 get status updates from now on.
  14 are asked once by email, since nothing shows that they agreed. They get nothing else before they say yes.
Would stay behind:
  3 left here, or were deleted. No list brings them back.
  1 row cannot be taken as it is:
    line 27: The date in "confirmed_at" cannot be read for sure. Write it like 2024-05-01.
Nothing was changed. Run it again without --dry-run to import them.
$ docker compose exec status stainlex status subscribers import /tmp/list.csv
$ docker compose exec status rm /tmp/list.csv
```

Import a list for which an owner stands:

```sh
$ stainlex status subscribers import staff.csv --owner ann@example.com --consent "Staff list, told on joining" --confirmed-at 2024-05-01
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The list was imported, or with `--dry-run` could be. Rows may have stayed behind: read the output. |
| 1 | The database cannot be used, another import is running, or Node.js is too old. |
| 2 | Invalid usage, or the file cannot be read. Nobody was imported. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, isRecorded, counts, choiceGoneCount, problemCount, problems, ignoredColumns}`. `isRecorded` is `false` with `--dry-run`. `counts` has `added`, `asked`, `setAside` (their address refuses email), `held` (their channel comes in a later version), `known`, `left`, `askedBefore`, `nothingToAsk` and `repeated`. `choiceGoneCount` is how many of the new ones have nothing left of what they chose. `problems` has the first 50 rows that stay behind, each with `line` and `text`. When the command does not do it, the document is `{schemaVersion, error}`. There is no published schema.

## See also

- [`stainlex status subscribers export`](status-subscribers-export.md)
- [`stainlex status subscribers`](status-subscribers.md)
