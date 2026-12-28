---
title: F50 status page design (v1), part 1 — architecture, publishing, the monitor link, incidents and downtime
version: 1
status: draft 2026-12-28, awaiting review
milestone: M22 to M26 (core release)
---

# F50 status page design, part 1

This page designs the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), a self-hosted replacement for
Atlassian Statuspage. Stainlex is an open-source SDK generator with an API monitor, `stainlex monitor`
([F48](../../02-spec/f48-stainlex-monitor.md)), which feeds this page.

The pages: this one (§0 to §8.2); [part 2](f50-status-page-design-2-v1.md) (§8.3 to §21: uptime, sign-in, subscribers,
the public page, CLI and API, import, security, privacy, operation, load, tests, Cloudflare); the
[appendix](f50-status-page-design-appendix-v1.md) (the one copy of every shape: tables, keys, commands, routes, files,
codes, states); [coverage](f50-status-page-coverage-v1.md) of Statuspage's 174 features; [decisions D241
on](../../06-decisions/decision-log-phase-4-f50-v1.md).

Facts about today's monitor come from the [code survey](status-page-code-survey-v1.md). Outside facts carry a key such
as (D1-BATCH), listed in [appendix 2](f50-status-page-design-appendix-2-v1.md) §K with URL and date. There is no task
list yet. "R2" to "R5" are releases (appendix 2 §J); Cloudflare's object store is always "the R2 store".

## 0. The design in one minute

1. The team writes in a **small admin server**. It keeps one SQLite file, email queue included.
2. On every change, and once a minute, the admin renders the page and **pushes plain files** to a store with another
   provider. Readers only ever touch those files.
3. The **monitor** writes a small file saying which checks are failing since when. The admin reads it once a minute,
   prepares a draft incident, and alerts the team. A person presses Publish.
4. If the admin is down, **the same command with `--without-admin`** writes to the public store directly. The admin
   takes the change in when it returns.

**Where this departs from the direction in the brief, and why**

| Direction | Here | Reason |
|---|---|---|
| Publishing is atomic | Atomic **per file**, ordered, and it repairs itself within a minute. Not atomic across files | An object store has no way to change several keys at once (S3-CONS). A pointer to a "current" folder needs a server or CDN rule in the reading path, which is what we are avoiding. Each page is complete by itself, so the worst a reader sees is an incident's own page a second before the front page names it |
| Component mapping: a shared config file (survey §6) | In the admin, on the component | An error in `config.yml` switches off all its settings, alert channels included. And the mapping is about the public page, which non-developers own |
| One container must be enough | Yes for the page. Checks run in the monitor's own container or runner | One process running both would make "the monitor died" and "the admin died" the same event. A compose file starts both, so it is still one command |

## 1. Architecture

```text
      readers, tools, feed readers                       subscribers            the team (phone, laptop, agent)
                 |                                    confirm | leave                    |
                 v                                            v                          v
   +-----------------------------+                 +----------------------------------------------------+
   | PUBLIC PAGE                 |                 | ADMIN  `stainlex status serve`, one container      |
   | plain files on a store+CDN  |                 |                                                    |
   | HTML, /api/v2, RSS, iCal    |                 |  port 8081: subscriber links   port 8080: admin    |
   | live.json   (freshness)     |<-- publish -----|  +--------+  +---------+  +--------+  +--------+  |
   | site.json   (public model)  |    changed      |  |publish |  | monitor |  | time   |  | email  |  |
   | publish.json (what is live) |    files        |  |        |  | reader  |  | steps  |  | queue  |  |
   | emergency/   (see §5)       |--- take in ---->|  +---+----+  +----+----+  +---+----+  +---+----+  |
   +-----------------------------+                 |      +------- one SQLite file ------------+       |
                 ^                                 +-----------^----------------+-------------|--------+
                 |                                             | read           | backup      | SMTP
   same command, --without-admin                               |                v             v
   (laptop with the store's key) ------------------+  +--------+---------+   private      mail provider
                                                      | MONITOR (F48)    |   store
                                                      | status feed file |
                                                      +------------------+
```

- **Four loops, one process.** Publish, read the monitor, take time-based steps (start a maintenance, send a reminder),
  send email. They run from one tick a minute plus "now" after a change. Each holds a lease row, so two copies running
  by mistake, or two overlapping Workers, never do the same job twice at once.
- **Every arrow is a pull or a repeatable push.** Nothing depends on a message that can be lost.
- **Two listeners.** The admin port can sit behind a VPN or proxy. The subscriber port must be public, because mail
  clients call it, and it serves six routes and no sign-in.

**Where to put the three parts.** The rule in the setup guide is one line: **the page and the admin must not share a
provider with the product, and better not a DNS zone either.** `status doctor` warns about both. A page on another cloud
failed its owner when the vendor used the same region ([raw 16
§3.1](../../99-method/raw/16-status-page-market-research.md)).

## 2. What breaks at 3 a.m.

| What fails | What readers see | What the team can do | What repairs it |
|---|---|---|---|
| The product | The page, with the draft waiting | Publish from the alert's link | — |
| The admin's host | The page, saying after 10 min that it may be out of date | `--without-admin` from any machine with the store's key | On restart the admin takes in what was written (§5.4) |
| The monitor | No change. Never an incident | They get "the monitor has gone quiet" | The next feed file |
| The identity provider | No change | `status sign-in-link` on the host. Open sessions keep working (7 days) | — |
| The mail provider | No change | A banner and a Slack alert: "email is stuck, 9,412 waiting" | The queue pauses, retries, and drops what is over 4 hours old |
| Slack | No change | The alert email still goes | Each alert channel is tried alone |
| The public store refuses writes | The last good page | An alert at once. The admin shows "not published yet" on the change | The next tick writes what is missing |
| The public store is down | The CDN's old copy for up to a day (`stale-if-error`, CF-EXP) | `status publish --to <other store>`, then change DNS | — |
| The CDN or DNS | Nothing | The same command, another name | The runbook; not automatic, on purpose |
| The admin's disk is lost | The page stays | `status restore`, on a new host | Public history newer than the backup comes back from `site.json` (§16.2) |
| Two people edit one incident | — | The second sees what the first wrote, with their own text kept, and chooses | — |
| A double click, a retried request | One update, one email | — | The change's own id (§4.2) |
| A rush of readers | The page, from the CDN | — | §18 |
| Midnight deploy goes wrong | The page stays | The old image and the backup taken before the upgrade | §16.3 |

**The worst case that remains:** the product and the page's store fail together *and* nobody has rehearsed the command.
So the command is the everyday command with one more flag, and `--drill` lets anyone practise without publishing.

## 3. Parts and packages

| Package | Holds | May import |
|---|---|---|
| `@stainlex/status` | Rules and states, the SQL statements, the page renderer, the publisher, the emergency writer. No `node:` import | `diagnostics`, `monitor` (feed types, HTML escaping, charts, theme) |
| `@stainlex/status-server` | Admin screens, API, sign-in, email queue, monitor reader, time steps, import. No `node:` import | `status`, `diagnostics`, `monitor` |
| `@stainlex/status-runners` | Adapters: `node:sqlite`, D1, S3, Cloud Storage, the R2 store, folder, SMTP, `node:http`, the Worker entry | both above, `monitor-runners` (its object clients) |

`core` wires them, `apps/cli` holds the commands, `docker/status/` the image. Three packages and not one, because the
emergency path must work without loading a server, and the vendor SDKs must stay out of code that also runs on Workers.
This follows `monitor` and `monitor-runners`.

**Ports** (role nouns to be added to the placement table):

| Port | Does | Adapters |
|---|---|---|
| `IStatusDatabase` | `readAll`, and `writeBatch`: several statements, all or none | `node:sqlite`; D1 (R2) |
| `IPublishTarget` | read, write with a condition, list, delete | folder, S3 (and S3-compatible), Cloud Storage; the R2 store's binding (R2) |
| `IStatusMailer` | sends one message, says accepted, try later or never | SMTP; Cloudflare Email (R2) |
| `ISignInMethod` | starts a sign-in, returns who came back | OpenID Connect, GitHub, email link |
| `ITeamAlerter` | tells the team | Slack webhook, email; Teams (R2) |

**No web framework and no UI framework (D254).** A handler takes a web `Request` and gives a `Response`, which Node 24
and Workers both have. A route table of plain data maps a method and path to a handler, a role and a rate limit; the
table is also what the security test walks (§15). Screens are HTML from the server with one small script. The admin has
fifteen screens of forms and lists; a framework would add a build step and a supply chain, and save little.

**One new runtime dependency:** `openid-client` 6.9.1 (MIT; it brings `jose` and `oauth4webapi`, both MIT; OIDC-LIB).
`micromark` 4.0.3 with its GitHub extension (MIT) turns incident text into HTML and is already in our lockfile; it is
safe by default (MM-SAFE). `nodemailer` is already used by the monitor; the core moves it to a release at least seven
days old, since several of its advisories are from this month ([raw 16
§6.2](../../99-method/raw/16-status-page-market-research.md)).

## 4. The store

### 4.1 One SQL schema, two hosts

- **Docker:** `node:sqlite`, in WAL mode with `synchronous=FULL`, so a saved incident survives a power cut (SQ-WAL). The
  file must be on a local disk; WAL does not work over a network file system (SQ-WAL). `doctor` checks.
- **Is it stable enough?** It is "release candidate" since Node 24.15.0 (N-SQL24) and 25.7.0, and still so in 26
  (N-SQL26). Not yet "stable". We accept it: it is SQLite itself behind a thin API, our pinned Node (24.22.2) and image
  (26.15.0) both have it, and only one adapter file touches it. `status serve` refuses a Node older than 24.15 with a
  clear message. The way out is `better-sqlite3`, behind the same port.
- **Cloudflare:** D1. It has no `BEGIN`, only `batch()`, which runs statements in one transaction, all or none
  (D1-BATCH). **So every write everywhere is one batch.** Code that runs on D1 also runs on SQLite, never the reverse,
  and the same contract tests run on both.
- **The only store of truth is this file.** Configuration that belongs to the host (addresses, keys) is in `status.yml`
  (appendix §B). Everything about the page is in the database and edited in the admin. No setting lives in both.
- **Several pages later.** What belongs to a page names it from the start, so R4 adds screens and does not rebuild
  tables. This is the only thing built ahead of need.

### 4.2 One rule for every write

Each write carries an id made when the form was opened (or by the API caller), and the page's revision it was based on.
The first statement of the batch inserts a row into `change`, whose `guard` column becomes NULL if the revision has
moved. NULL is not allowed there, so the whole batch rolls back.

```sql
INSERT INTO change (id, pageId, guard, ...)
VALUES (:changeId, :pageId, (SELECT 1 FROM page WHERE id = :pageId AND revision = :seen), ...);
UPDATE page SET revision = revision + 1 WHERE id = :pageId;
-- the real work follows
```

That one row gives four things at no extra cost:

- **No lost update.** If someone else changed a *different* thing, the service reads again and retries by itself, up to
  three times. If it was the *same* incident, the person is asked.
- **No double submit.** The same id twice breaks the primary key. The second request gets the first one's result.
- **A complete audit log.** A write without a log row cannot happen, because the log row is what lets it through.
- **A revision number** for publishing (§5).

Tried on Node 24.22.2 on 2026-12-28: a repeated id and an old revision both rolled back. It makes writes to one page
wait for each other, which is fine at a few writes a minute.

### 4.3 What a component's status is

In Statuspage an update sets a component's status directly, so, by our reading, resolving incident A can turn it green
while incident B still says it is down. Here each open incident **claims** a status for each of its components, and the
shown status is the worst of: the open claims, an active maintenance's "under maintenance", and the status set by hand.
Resolving an incident gives up its claims. Every change of the shown status closes one row and opens the next in
`componentStatusSpan`, in the same batch. Uptime is computed from those rows (§8.4).

## 5. Publishing

### 5.1 One pass

A pass runs right after a change and once a minute. It is always the same steps:

1. Read `publish.json` from the store: the revision that is live, the hash of every file, and its entity tag.
2. List `emergency/`. Take in anything new (§5.4).
3. Render every current file from the database. Rendering is a pure function: the same data gives the same bytes (P3).
4. Compare hashes. Write only what differs, in this order: assets, incident pages, history, feeds and `/api/v2`,
   `site.json`, and the front page and `summary.json` last.
5. Write `publish.json` **only if its entity tag is still the one read in step 1**.
6. Write `live.json`, which says when this last worked.

- **Stopped anywhere, run again.** The start of a pass is noted in the database. If it did not finish, the next pass
  writes every file, since a half-written store can no longer be compared by hash. The CLI, and the first pass after
  taking in its changes, always write every file.
- **Two writers.** If step 5 is refused, someone else published. Go back to step 1 and write every file, not only the
  changed ones, because the two passes may have mixed. After five refusals, alert and wait for the next minute.
- **Nothing changed:** one read, one list, one write (`live.json`). Once an hour the whole store is listed, and a file
  whose entity tag is not the one we were given is written again and reported.
- **The check on conditional writes.** S3 has `If-Match` and `If-None-Match` (S3-COND), the R2 store's S3 interface has
  both (R2-S3), Cloud Storage has generation conditions (GCS-COND). A store that ignores them would lose updates
  silently, so `doctor` and the first start **test** it with a probe file and refuse the store if the test fails.
- **A folder target** writes to a temporary name and renames. It is for a preview and for people with their own web
  server on another host.

### 5.2 What the reader's browser does

- Files are sent with `max-age=30, stale-if-error=86400`. A change is visible everywhere about a minute after the click.
  No cache purge is needed, so no CDN key is needed.
- A small script reads `live.json` once a minute. A new revision: it swaps the content in place and announces it to
  screen readers. A `checkedAt` older than ten minutes, or `live.json` unreachable three times: it shows "**This page
  may be out of date.** Last confirmed 14:02."
- Without JavaScript the page shows when it was last changed, and says plainly what that time means.

### 5.3 What is never written

Files are built from `site.json`'s type, a list of allowed public fields filled by one mapper. It is not the internal
model with fields removed, which leaks each time a field is added (survey §3.3). Check names, monitor text, drafts,
authors, subscribers and notes have no field there. A test publishes a database full of marked private strings and
searches every file for them.

**So one bucket is enough, and all of it may be public.** That removes a class of mistake: nobody has to know which
prefix is private. Backups and the monitor's history are private, and `doctor` refuses to run when either address is
inside the public one.

### 5.4 Writing without the admin

`stainlex status incident open … --without-admin` runs on any machine with `status.yml` and the store's key. No server,
no sign-in, no email.

1. It reads `publish.json` and `site.json`. `site.json` holds everything needed to draw the current page: settings,
   components, 90 days of history and the 50 newest events. All of that is public already.
2. It writes the change as `emergency/<id>.json`, create-only. **This file is the record.** What follows is only
   display.
3. It renders with the same renderer and publishes by the same steps as §5.1.

When the admin returns, step 2 of its first pass finds the file, runs it through the same validation and the same write
path as the API, with the file's id as the change id, and then publishes. So it is taken in exactly once, and the page
never goes back. The admin deletes the file only after a pass that contains it has finished.

- **Subscribers are not emailed by the CLI,** which has no list. After taking the change in, the admin does not email by
  itself either: hours may have passed. It shows "2 updates were published without the admin. Subscribers were not
  told." with a button.
- **If the admin is alive but unreachable for people,** it takes the file in within a minute. Both writers converge.
- **Version difference.** `publish.json` names the stainlex version that wrote it. If the CLI is too old to read the
  model, it stops and prints the exact `npx @stainlex/cli@<version> …` line to run.
- **Who may do it:** whoever holds the store's key, which already lets them replace the page. The setup guide says to
  keep that key somewhere that does not need the company's sign-in.
- **Rehearsal.** `--drill` does all of it except the public writes. `doctor` reminds the team after 90 days without a
  drill.

## 6. The monitor link

### 6.1 First, changes to the monitor (milestone M22)

The survey found gaps that hurt F48's own users: an outage's start is lost when it ends, a run cut off at its time limit
stores nothing, four checks at a time are too few, and slow looks the same as dead. They are fixed first, as a release
of their own, listed in [appendix §G](f50-status-page-design-appendix-v1.md). The monitor then writes one new small file
per location, the **status feed**: for each check its state, since when, and the recent outages. About 15 KB for 100
checks.

### 6.2 Pull, not push

The admin reads the feed from the monitor's own history store once a minute, with a read-only key. The other way, a
signed webhook to the admin, was rejected: the monitor's webhook is not queued, so one lost message leaves an incident
open for ever (survey §4), and it needs the admin to be reachable from the monitor. A file read again each minute heals
by itself. Cost: up to a minute of delay.

A feed that is older than three intervals (at least five minutes) is **quiet**: its checks count as unknown, the team is
told, and nothing public changes. The feed usually lives with another provider, so a monitor whose own network is broken
cannot write it, and goes quiet instead of reporting every service down.

### 6.3 From checks to a component

A component's screen has a list, "Checks that watch this", filled from the feed. That is all there is to set up.

- All of its checks failing: major outage. Some: partial outage. Only slow: degraded performance. Any check can be given
  a fixed status instead.
- With several locations the monitor's own quorum decides whether a check is failing.
- A skipped check (a missing secret, say) is unknown, not failing. The team is told that the check cannot run.
- A component with no checks is moved only by people. A check on no component is only the monitor's business.

### 6.4 Confirm, then one incident at a time

- **Confirmed** when the component has failed in at least two runs in a row spanning at least **2 minutes**. **Clear**
  when it has passed in at least two runs in a row spanning at least **5 minutes**. Time and not a count of runs,
  because runs get slower exactly when things break. Both numbers can be changed per component; nobody should need to.
- **One open thing per component.** While a draft or incident covers a component, new failures are added to its private
  timeline and make nothing new.
- **Failures close together are one event.** A component confirmed within 10 minutes of an unpublished draft joins it.
- **Coming back.** A failure within 30 minutes of clearing reopens the same draft, or, for an automatic incident, adds
  an update to it. That is the answer to flapping.
- **Maintenance.** While a component is under maintenance, and for 5 minutes after, its checks open nothing.
- **Start time** is the first failure, not the confirmation.

With a one-minute check: first failure, confirmation 2 to 3 minutes later, plus up to 1 minute to read the feed. A draft
and an alert in **about 4 minutes**, before PagerDuty's advice of a first post within five (raw 16 §4) has passed.

### 6.5 The draft

The admin writes a draft from the component's template: public name, plain sentence, no check name and no error text.
The alert (Slack and email) says what failed, since when, and links to the draft. The link never publishes by itself,
because mail scanners open links. Behind sign-in the person sees the exact public text and the number of people who will
be told, and presses **Publish**.

| Then | What happens |
|---|---|
| Nobody acts | The alert repeats after 10, 30 and 60 minutes, then stops. The monitor's own channels do the paging |
| It recovers first | The draft is withdrawn and the team told. Two buttons: publish it as a past incident, or leave it |
| Someone dismisses it | Nothing more for this outage. A later one starts fresh |
| It recovers after publishing | The incident shows "all checks pass since 03:40" to the team, with a one-click "resolved" text. A person decides |

### 6.6 Automatic, per component

One switch: "Publish without asking". A second one, off by default: "and email subscribers". Telling 10,000 people on a
machine's word should be a choice of its own.

- On confirmation the draft is published at once. On clear it is resolved with a plain text. The team is told of both.
- **A person who touches it owns it.** After any human update the automation only adds private notes.
- **A brake.** After three automatic incidents on a component in 24 hours, it goes back to drafts until midnight, and
  the team is told why.

## 7. Incidents

States are in [appendix 2](f50-status-page-design-appendix-2-v1.md) §I. Points that are choices:

- **Four public states,** as Statuspage: investigating, identified, monitoring, resolved. Any order is allowed, since
  real incidents go backwards. A resolved incident can be reopened, which Statuspage users do by editing.
- **Impact** follows Statuspage's documented rules, and can be overridden.
- **Tell subscribers** is ticked by default and shows the number of people. It works without a component too: those who
  follow the whole page are told. Statuspage cannot do that.
- **Backfill** never notifies, and may name components, which changes uptime for those hours.
- **Editing a past update** is allowed. The page marks it "edited"; the old text stays in the change log.
- **Deleting** asks for the incident's name, removes the files, and keeps the text in the change log.
- **Postmortem:** one Markdown text on a resolved incident, saved as you type, published separately.
- **Templates:** name, optional folder, title, text, state, components. Twelve good ones ship. `{components}` is filled
  in.
- **Reminders to the team** about an open incident: after 3, 6, 12 and 24 hours, then **every 24 hours**. Statuspage
  stops after 24. The same for a component left in a bad state.

## 8. Planned downtime

### 8.1 The flow

Home has two buttons: **Report a problem** and **Add downtime**. On a phone:

```text
+---------------------------------------+    +---------------------------------------+
| Add downtime                          |    | Database upgrade          Scheduled   |
| What are you doing?                   |    | Sun 10 Jan, 22:00 to 23:00            |
| [ Database upgrade                  ] |    | your time (London)                    |
| Which parts are affected?             |    | [ Start now ]  [ Change ]             |
| [x] Payments API    [ ] Dashboard     |    | [ Cancel this downtime ]              |
| [ ] Webhooks        [ ] Everything    |    +---------------------------------------+
| When?   Your time: London             |      While it runs:
| [10 Jan] [22:00]  for [1 hour      v] |      [ Finish now ]  [ +30 min ]  [ +1 h ]
| Ends 23:00. 22:00 UTC. 17:00 New York |
| > Message and other options           |      New York is the page's own zone. It is
| 412 people will be told now, 1 hour   |      shown only when it is not the viewer's.
| before, at the start and at the end.  |
| [        Schedule downtime          ] |
+---------------------------------------+
```

1. **Three things.** The date starts at the next full hour, the length at one hour. With one component it is ticked.
2. **The message writes itself:** "We are doing planned work on Payments API. It may be unavailable during this time."
   It can be changed under "Message and other options", with the switches of §8.2 and the templates.
3. **One button.** The sentence above it says exactly what will happen, so no confirm step is needed.
4. **It checks for you.** A start in the past asks "Is it running now?". An overlap with other downtime on the same
   component is shown, not refused. A daylight-saving change inside the window shows both offsets.
5. **It saves as you type,** in the browser, so a lost signal loses nothing.

By command: `stainlex status downtime add "Database upgrade" --component payments-api --start 2027-01-10T22:00 --for
1h`. A time without an offset is in the page's zone, and the command prints it in three zones before it answers.

### 8.2 What happens by itself

| Moment | Default | Can be switched off |
|---|---|---|
| Saved | On the page; subscribers told | the telling |
| 3 hours before | The team told | in settings |
| 1 hour before | Subscribers reminded | yes. R2 adds more times, such as 7 days and 1 day |
| Start | "In progress"; components "under maintenance"; subscribers told | each of the three |
| End | "Completed"; components released; subscribers told | each of the three |

- **It does not finish over a failing service.** If the component's checks still fail at the end time, the maintenance
  stays in progress and the team is asked: extend, or finish and report a problem. Statuspage, with no checks, would
  turn it green.
- **The server was down at the start time.** On return, each missed step is recorded with its planned time. Notices more
  than 15 minutes late are not sent: "starts in one hour" after the start is worse than nothing.
- **Meanwhile the page is still right,** because it prints the window, and its script marks a window that has begun as
  "planned window now".

Cancelling, extending, repeating and uptime (§8.3, §8.4) open [part 2](f50-status-page-design-2-v1.md).
