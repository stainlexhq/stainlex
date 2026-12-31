---
title: stainlex status import statuspage
description: "Import your page from Atlassian Statuspage."
order: 34
group: Status
---

# stainlex status import statuspage

<!-- generated:start -->
Import your page from Atlassian Statuspage: its settings, components, uptime, incidents, planned downtime, templates and subscribers. The API key comes from the variable STATUSPAGE_API_KEY. Nobody is sent anything. Run it again to bring over what is new: what you changed here stays.

**Usage**

```sh
stainlex status import statuspage [flags]
```

**Flags**

- `--page <id>`

  the page to import, when the account has several

- `--dry-run`

  say what would come over, and change nothing

- `--old-subscribers <keep|ask>`

  what to do with people added before 29 February 2024, perhaps without being asked

  Choices: keep, ask

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it needs a key that opens a whole Statuspage account, and brings its people over. Run it on the host.
<!-- generated:end -->

It does what the screen **Import** of your admin does, and prints the same report.

## Before you run it

- **Make an API key at Statuspage.** An owner of the account makes it; [Atlassian says how](https://support.atlassian.com/statuspage/docs/create-and-manage-api-keys/). It opens the whole account, so give it an end, and delete it once you have moved. You need it again on the day you switch.
- **Give the key in the variable `STATUSPAGE_API_KEY`,** never as an argument. It is held in memory while the page is read, and is in no file, log or output.
- **Run it on the host of your status page,** beside the running server. It needs the `status.yml` there, whose store keeps your logo.

## How long it takes

Statuspage takes about one question each second. A small page takes a minute. With 50 components, or 25,000 subscribers, it can take a few minutes, and each day with downtime takes some questions more. How far it is stands on stderr every 15 seconds.

You can stop it at any time, and the next run goes on from there. What was read more than an hour before is read again, but for the uptime of days that are over. A finished reading is used again for an hour, so the import after a `--dry-run` starts at once.

## Rules

- **`--dry-run` changes nothing on your page.** It reads the account and says what comes over, what waits for a later release, and what stays at Statuspage.
- **Nobody is sent anything,** now or later: no email about old incidents, and none about planned downtime that comes over.
- **Your page is not published before its incidents are here,** so that it does not look well during an outage. If the import stops before that, the page waits for ten minutes at most, or for twenty while an import is at work again, or until your team publishes an incident. Run the command again, or press **Go on** in the admin; a server that starts again goes on by itself.
- **Run it again on the day you switch.** It brings over what is new and what has changed there, and the report says what that was. What you changed here stays, and the report names it. Whoever left never comes back.
- **People added before 29 February 2024** may never have been asked. If there are any, nothing is imported until you say what to do with them: `--old-subscribers keep` leaves them as they are, and `--old-subscribers ask` sends each one email to confirm, and nothing else before they say yes.
- **A page that only some people may read is not imported.** Here everybody could read it.
- **When the account has several pages** it lists them, and you name one with `--page`. A page that you imported before is found by itself. The others can go on your [status hub](../guides/status-page-hub.md).

## Examples

See what would come over, then import it:

```sh
$ export STATUSPAGE_API_KEY=…
$ docker compose exec -e STATUSPAGE_API_KEY status stainlex status import statuspage --dry-run
$ docker compose exec -e STATUSPAGE_API_KEY status stainlex status import statuspage
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The page was imported, or with `--dry-run` could be. Read the report: it names what to look at. |
| 1 | Statuspage could not be read, the import was stopped, a question needs an answer, another import is running, or the database cannot be used. Nothing that was read is lost. |
| 2 | Invalid usage: no key, or an account with several pages and no `--page`. Nothing was changed. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, isRecorded, pageName, lines, added, refreshed, problems, otherPages, question}`. `isRecorded` is `false` with `--dry-run`, and while the question is open. `lines` has everything of the account with `subject`, `outcome` (`carried`, `waiting` or `left`), `code`, `count`, `title`, `text`, `names` and `unnamedCount`; a `count` of 0 is something your account has none of. After an import `lines` has only what waits and what stayed; `added` has what it brought, and `refreshed` what it wrote anew because Statuspage had something else by then, both in the same shape. `problems` names what to look at after an import, each with `name` and `text`. `otherPages` are the other pages of the account that everybody may read. When the command does not do it, the document is `{schemaVersion, error}`. There is no published schema.

## See also

- [`stainlex status subscribers import`](status-subscribers-import.md), for a list from another program
- [`stainlex status import`](status-import.md)
