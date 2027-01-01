---
title: stainlex status import instatus
description: "Import your page from Instatus."
order: 35
group: Status
---

# stainlex status import instatus

<!-- generated:start -->
Import your page from Instatus: its settings, components, uptime, incidents, planned downtime, templates and confirmed subscribers. The API key comes from the variable INSTATUS_API_KEY, and needs the role Member to read the subscribers. Nobody is sent anything. Run it again to bring over what is new: what you changed here stays.

**Usage**

```sh
stainlex status import instatus [flags]
```

**Flags**

- `--page <id>`

  the page to import, when the account has several

- `--dry-run`

  say what would come over, and change nothing

- `--old-subscribers <keep|ask>`

  what to do with the people of the old page, who may never have been asked

  Choices: keep, ask

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it needs a key that opens your Instatus page, and brings its people over. Run it on the host.
<!-- generated:end -->

It does what the screen **Import** of your admin does, and prints the same report.

## Before you run it

- **Make an API key at Instatus,** under Developer, New key; [Instatus says how](https://instatus.com/help/api). Choose the role Member: a key with the role Editor may not read your subscribers. If a key may not read them, the report says "Your subscribers stay at Instatus", and the rest can come over without them. Choose "Can only view", this one page, and an end. You need the key again on the day you switch; delete it once you have moved.
- **Give the key in the variable `INSTATUS_API_KEY`,** never as an argument. It is held in memory while the page is read, and is in no file, log or output.
- **Run it on the host of your status page,** beside the running server. It needs the `status.yml` there, whose store keeps your logo.

## Rules

- **`--dry-run` changes nothing on your page.** It reads the account and says what comes over, what waits for a later release, and what stays at Instatus.
- **Nobody is sent anything,** unless you choose to ask your subscribers first.
- **Everybody who is confirmed there may never have been asked.** A team can add people at Instatus without asking them, and Instatus does not say who was. So nothing is imported until you say what to do with them: `--old-subscribers keep` leaves them as they are, and `--old-subscribers ask` sends each one email to confirm, and nothing else before they say yes.
- **What your page does not show stays at Instatus.** The report names such components, maintenances and postmortems, and has only the number of private incidents, except those that are here from an earlier import: it names these, and they stay here until you delete them. To find out, the command also reads your public page, without the key.
- **Whoever is missing at Instatus on a later run is taken out here,** unless they confirmed or chose something here themselves. Any doubt about the list keeps everybody, and the report says why. [When that is](../quickstarts/migrate-from-instatus.md#who-is-taken-out-later). Who had left before the first run nobody can tell.
- **Run it again on the day you switch.** It brings over what is new and what has changed there, and the report says what that was. What you changed here stays, and the report names it.
- **A page that only some people may read is not imported.** Here everybody could read it.
- **When the key opens several pages** it lists them, and you name one with `--page`.

You can stop it at any time, and the next run goes on from there. Instatus takes 100 requests in 5 minutes for most of what is read, so the command asks about once in three seconds. Each past maintenance takes a request of its own: 300 of them take about 17 minutes, and twice that once your domain leads to the new page. For subscribers Instatus takes only 45 requests in 5 minutes, each for up to 100 people.

## Examples

See what would come over, then import it:

```sh
$ export INSTATUS_API_KEY=…
$ docker compose exec -e INSTATUS_API_KEY status stainlex status import instatus --dry-run
$ docker compose exec -e INSTATUS_API_KEY status stainlex status import instatus --old-subscribers ask
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The page was imported, or with `--dry-run` could be. Read the report: it names what to look at. |
| 1 | Instatus could not be read, the import was stopped, a question needs an answer, another import is running, or the database cannot be used. Nothing that was read is lost. |
| 2 | Invalid usage: no key, or an account with several pages and no `--page`. Nothing was changed. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints the document of [`status import statuspage`](status-import-statuspage.md#json-output) with `source`, which is `instatus`. When the subscribers could not be read it also has `subscribers`: `refused` when the key may not read them, `unexpected` when their list has no end or a form that this release does not know, `failing` when Instatus failed again and again when it was asked for them.

## See also

- [Move from Instatus](../quickstarts/migrate-from-instatus.md), with every step
- [`stainlex status subscribers import`](status-subscribers-import.md), for a list from another program
- [`stainlex status import`](status-import.md)
