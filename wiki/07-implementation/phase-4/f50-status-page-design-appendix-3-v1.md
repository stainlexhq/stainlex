---
title: F50 status page design appendix 3 (v1): public files and documents
version: 1
status: approved by the user 2026-12-29
---

# F50 status page: design appendix 3, public files and documents

Sections E and F of [appendix 1](f50-status-page-design-appendix-v1.md), moved here unchanged on 2026-12-29, and the end of its section D, moved on 2026-12-30. A link to appendix 1 §E or §F means this page.

## D. The API of incidents, downtime and drafts

As built (task 1761, 2026-12-29), for incidents, downtime and drafts:

- **Telling people** (task 1796): `deliver_notifications` decides about an update, `scheduled_remind_prior` and the two
  `auto_transition_deliver_notifications_at_…` about downtime. The answer of a change has `people_told`, `null` while no mail goes out.
  `reminder_intervals` (`null`) and the keys for tweets are taken, not kept.
- **On the screens** (task 1796): while no test email has passed, they say that nobody is told, and nothing written then is told later
  by itself. Home asks about updates made without the admin for 7 days. Each download of the subscribers' list is in the change log.
- **The clock** (task 1796): a reminder is skipped when people heard anything in the hour before it, and dropped when it is 15 minutes
  late or the downtime was moved. An automatic incident is told only when each of its components may tell, and its end to whoever
  heard of the beginning. More time and a cancellation are told when people have heard of the downtime; more time then adds a sentence.
- **A state of an incident without a `body`** gets a fixed public sentence, such as "We know what is wrong."
  (`pageWords.usualUpdates`); a draft that is published keeps its own text. The rule that readers never see an empty
  update stays: anything else without a text answers 422, unless it starts, completes or cancels downtime. A time needs
  its offset, and is in the years 2000 to 2100, on the screens as well.
- **`metadata` is kept and comes back,** for either kind: an object of objects, 5 levels deep and 10,000 characters of
  JSON at most. A new one takes the place of the old. It is on no public file.
- **Lists** are in the order of the `/api/v2` files, the newest start first. `unresolved` has incidents only, `scheduled`
  all planned downtime, `upcoming` what is to come and `active_maintenance` what is going on. `GET P/incidents` has both,
  with `q`, `page` and `limit`. No list and no address of an incident gives a draft.
- **A cancelled downtime is `completed`,** and its last update says that it was cancelled, as in the `/api/v2` files.
- **A past incident** has `backfilled` and `backfill_date`. With + `started_at` and + `resolved_at` its components count
  in uptime. One created as `resolved` without any time is over now, and has no length.
- **+ `extend`** takes `scheduled_until`, and **+ `cancel`** needs no body; both may have a `body` for readers.
- **+ `publish`** needs no body, and takes what a change of an incident takes. `GET P/drafts` has the drafts that wait for
  a decision, not the dismissed and the withdrawn ones.
- **+ `preview`** answers with the incident as it would be, and with `html`, the admin's own drawing. It writes nothing, so
  a `read` key may ask. It does not preview downtime.
- **`GET P/preview`** (task 1762): its shapes are in the API's document. `-` stands for the page's id.

## E. Public files

`Cache-Control: public, max-age=30, stale-if-error=86400`, but `assets/` for a year. HTML files have no ending on object
stores; a folder target writes `<name>/index.html`.

| Key | Holds |
|---|---|
| `index.html`, `404.html` | The front page; not found |
| `incidents/<id>` | One incident or downtime, with its postmortem |
| `history`, `history/<yyyy-mm>`, `uptime` | Latest three months; one month; uptime by month |
| `history.rss`, `history.atom` | 25 newest events |
| `maintenance.ics` (R2) | Upcoming and last 90 days of downtime |
| `api/v2/summary.json`, `status.json`, `components.json` | As Statuspage |
| `api/v2/incidents.json`, `incidents/unresolved.json`, `incidents/<id>.json` | As Statuspage |
| `api/v2/scheduled-maintenances.json`, `…/upcoming.json`, `…/active.json`, `components/<id>.json` | As Statuspage |
| `embed.js`, `badge.svg` (R2) | For the team's own site |
| `assets/<hash>.<ext>` | Style, script, logo, favicon |
| `live.json`, `publish.json`, `site/<hash>.json`, `passes/<serial>.json`, `emergency/<id>.json`, `drill.json` | §F. The design calls the live `site/<hash>.json` simply `site.json` |

**What a page carries for its script** (task 1737). These attributes are the contract, never class names; it only grows,
since an open tab runs yesterday's script on today's page. Times are UTC, like `2026-12-29T14:44:00.000Z`.

| Attribute | On | Says |
|---|---|---|
| `data-status-serial` | `<html>`, every HTML file | The serial number; `final` on a page that never asks (a past event, a past month, `404.html`) |
| `data-status-changed`, `data-status-live`, `data-status-zone` | `<html>` | When the data last changed (never the time of the pass: the same data gives the same bytes); the address of `live.json`; the page's time zone |
| `data-status-key` | Every child of `<main>`'s grid, each event, update, group, part, tickable part and "Get updates", **and any plain wrapper of these**; the box of the notices | A name unique in the page and the same in every version, such as `part:<id>`. By it an element is kept, with its focus, text and open lists |
| `data-status-notice="old"`, `"by-hand"` | The two notices, both always there and `hidden`, in a `role="status"` box | Shown by removing `hidden`, so the style must respect `hidden` (and dim the headline by it, not by `:target`). `data-status-time` inside is an empty `<span>` for the time |
| `data-status-announce="Page updated."` | An empty `.hidden-text` with its own `role="status"` | The words read before the `<h1>` after a change |
| `data-status-sign-up`, `data-status-sign-up-failure` | The form for emails; each message for a sign-up that did not arrive: `refused`, `tooMany`, `unreachable` | The script sends the form and stays on the page. It shows one message by removing `hidden`, and a newer page leaves them alone (task 1786) |
| `data-status-old` | The `<title>` of a hub | The title of the tab while the page may be out of date |
| `data-status-starts`, `data-status-ends` | Each planned event | Its window. Inside, `data-status-window="planned"` and `"now"` (`hidden`) are its two labels |
| `data-status-when="current"`, `"old"` | What rests on the states of other status pages; what is said in its place, `hidden` | While the notice `old` is shown, the script hides every `current` one and shows every `old` one (task 1856) |
| `data-status-id-pattern` | A wrapper on `404.html` | What an id in an old address may be: 20 to 40 letters and digits. The script of `404.html`, which no other page loads, sends `/<id>`, `/incident/<id>` and `/maintenance/<id>` to `/incidents/<id>` when there is a page (task 1907) |

The script is `<script src="…/assets/<hash>.js" defer>`. The page's policy needs `script-src`, `style-src` and `connect-src`
`'self'`, and no `require-trusted-types-for`. The front page with the form for emails also names the origin of `subscriberUrl` in
`connect-src` and `form-action`; no other page does. There is one `<main>` and one `<h1>`, and no `style` attribute.

## F. Documents

```text
serial          the larger of the highest known + 1 and the seconds since 1970, in every document (design §5.1)
live.json       { serial, checkedAt, writer: admin | cli }
publish.json    { schemaVersion, serial, writtenAt, writer, generator: "<stainlex version>",
                  changedAtMs,              as in site.json, so that one read tells whether anything changed (1735)
                  adminChangeMark,          the last content change an admin published; the CLI copies it over
                  site: "<hash>",            the live site/<hash>.json; older ones are deleted after a day,
                                             or at once when an incident was deleted: they still hold it
                  files: { "<key>": { sha256, entityTag } },
                  images: ["<key>"],         the team's logo and icon, which the admin stores itself; not in files
                  dropped: { "<key>": <ms> } } what left files or images and is still stored, and when it left (1736)
                  committed only if its own entity tag has not changed
passes/<serial> { serial, startedAt }        create-only, before a pass writes its first page; deleted when it has
                                             ended, so one that is there is under way or was stopped (1736)
site.json       { schemaVersion, serial, changedAtMs, days: { firstDay, lastDay }, overallStatus,
                  page: { id, name, url, timeZone, headline, description, links: [{ label, url }], theme,
                          accentColour, logoKey, darkLogoKey, isNameInLogo, faviconKey,
                          isHiddenFromSearch, subscriberUrl,    subscriberUrl since version 2; missing without sign-up
                          isPoweredByHidden },                  since version 3
                  groups: [{ id, name, description, position, createdAtMs, updatedAtMs }],
                  components: [{ id, groupId, name, description, position, startDate, createdAtMs, updatedAtMs,
                          shownStatus, ownStatus, isShownOnlyWhenDegraded, uptime }],
                          uptime: { uptimePercent, runs: [{ firstDay, dayCount, status }],
                                    spans: [{ status, startedAtMs, endedAtMs }],
                                    importedDays: [{ day, dayCount?, majorSeconds, partialSeconds }] }, null if not shown
                  events: [{ id, kind, state, name, impact, publishedAtMs, updatedAtMs, startedAtMs,
                          monitoringAtMs, resolvedAtMs, scheduledForMs, scheduledUntilMs,
                          postmortem: { text, publishedAtMs }, components: [{ componentId, name, status }],
                          updates: [{ id, state, text, displayAtMs, createdAtMs, editedAtMs,
                                      components: [{ componentId, name, oldStatus, newStatus }] }] }],
                          open, planned, last 90 days, and at least the 50 newest
                  emergencyIds[] (the files of emergency/ this model holds, or a person has decided about; one that
                          waits in conflict is not in it; an id leaves when its file is deleted) }
emergency/<id>  { schemaVersion, id, at, generator, pageId,
                  incidentId (made by the CLI for the two actions that open something), action, fields }
drill.json      { at, generator }            the last `--drill`; replaced by the next one. No page, pass or sweep reads
                                             it, only `doctor` for DrillDue (ruled 2026-12-29)
```

| Action | Fields it may hold, and no other |
|---|---|
| `openIncident` | `name`, `state`, `message`, `components: [{ id, status }]`, `startedAt` |
| `addUpdate`, `resolve` | `state` (not for `resolve`), `message`, `components` |
| `addDowntime` | `name`, `message`, `componentIds`, `scheduledFor`, `scheduledUntil` |
| `startDowntime`, `finishDowntime`, `cancelDowntime` | `message` |
| `changeDowntime` | `scheduledFor`, `scheduledUntil`, `message` |
| `setComponent` | `componentId`, `status` |

An unknown action or field is refused by the CLI before it writes, and is a conflict in the admin. An update's public id
is the file's id, so it is the same in the CLI's page and in the admin.

**Settled in task 1738.** `emergency-fields.function.ts` says what each file does, for the CLI and the admin alike.
- Times are UTC, like `2026-12-29T14:44:00.000Z`. `at` is the time of writing, but always later than all its writer had
  read, whatever its clock says. So a file comes after those its writer had read, and the order is `at`, then `id`.
- An `addDowntime` whose `scheduledFor` is not after `at` is running.
- A file put in its place late sends the files after it through the rules once more: a text without a state, written half
  a second after somebody else's `resolve`, does not reopen the incident.
- An impact that does not follow from the components was set by hand, and stays. Any other follows them.

**Settled in task 1742,** for the admin that takes these files in.
- An incident or a downtime gets its files from the code that draws the page without the admin, so it is the same page, with
  the same ids, addresses and times. Every time counts from `at`, also when `at` is ahead of the server's clock, and a
  component set by hand counts from `at` too. Only the change log has the time of the intake.
- A file in conflict that is not on the page is tried again when there is a new file or the page has a new revision, not by
  every pass. A late file can also push out one that was taken in; that one is a conflict then.
- An emergency id counts as held when its file was taken in or decided about, or when an update with that id is in a timeline.
- The admin deletes these files last of all, after `live.json` and its own file in `passes/`. If they went earlier, a command line
  that misses its own file could take the older page for the live one.
- After a command line has published, the next pass of the admin commits `publish.json` even if the page is the same, and only
  then deletes the files. Else no change id would tell that an old copy of the database lacks them.
- The admin that deletes a file does not publish again for that alone: the id leaves the model with the next change. A new
  process does not know what the last one deleted, and publishes once more.
- `publish --to` takes in the files of the new store, and copies those of the old store the database does not know, also when
  they are only recorded there. If it cannot list the old store, `Status/OldPagesMissing` says to look there. A preview and a
  dry run take nothing in, since they write nothing.
- `publish --to` refuses an old copy of the database, by the `publish.json` of the store it leaves, and a restored one that no
  owner has looked at. When no `publish.json` can be read, neither at the public address nor in the old store, it refuses too,
  unless somebody says `--allow-older`.
- An update taken in never asks for people to be told (`isTellingWanted` is 0).
- **After a restore:** first what is public comes back from the model, then the first pass takes in `emergency/`. In between
  `publication.takenInAt` is 0: caught up with the page, and nobody has read these files yet. So the one gate, which also
  waits for an owner, does not open early.
- **An old copy** is a database whose change log lacks `adminChangeMark`, whatever its revision: two databases count on from
  the same number, so revisions are compared only within one log. The mark is random and made by the server for each content
  change, because a change's id may be a client's `Idempotency-Key`, which is no public text and can be sent again to the copy.
  The clean-up of the log keeps the marked row. The state is noted in `publication.behindSince`, does not end by itself, also not
  when `publish.json` is damaged or gone. Every screen says that nothing saved now is published, and so does the answer of every
  change through the API, in `publishing_problem` (the header `Publishing-Problem` where there is no body).
- **A restored database** may publish over the very edition whose content it took back (`takenBackChangeMark`), and over no
  other. So a copy of it that is put in place later is an old copy like any other.
- **What a restore keeps** is decided by the mark. When the log has it, what was changed after it is news, deletions included.
  When it has not, the page is right about all it shows, settings included, and an owner is asked about every incident, group and
  component that is not on it. What was changed in the old copy after its last publish is listed on Home until an owner has looked.
- `live.json` never goes back: who confirms an edition reads it first, and stops when its number is higher.
- **A file nobody can use** is kept, stops nobody, and is not taken in: one over 256 KB (`emergencyLimits`; the largest stainlex
  writes is under 220 KB), one with another page's `pageId`, and one dated more than a day ahead. The size is looked at before
  reading. A command line refuses to write when its clock is more than a day behind the store's. One whose clock is a day
  ahead learns it from the time the store gives its file: it deletes the file, publishes nothing and says so. The store's time also
  counts for everybody else, so such a file never gets on the page when its day has come; it needs a person.
- A key in `emergency/` whose name is not an id of ours is not read. Home has one line with their number.
