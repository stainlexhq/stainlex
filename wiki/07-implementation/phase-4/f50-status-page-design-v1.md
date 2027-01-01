---
title: F50 status page design (v1), part 1 — first steps, architecture, the store, publishing, writing without the admin
version: 1
status: approved by the user 2026-12-29
milestone: M22 to M26 (Preview and Core)
---

# F50 status page design, part 1

This page designs the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), a self-hosted replacement for
Atlassian Statuspage. Stainlex is an open-source SDK generator with an API monitor, `stainlex monitor`
([F48](../../02-spec/f48-stainlex-monitor.md)), which feeds this page.

The pages: this one (§0 to §5); [part 2](f50-status-page-design-2-v1.md) (§6 to §10: the monitor link, incidents,
planned downtime, uptime, the admin and signing in, subscribers); [part 3](f50-status-page-design-3-v1.md) (§11 to §22:
the public page, CLI and API, import, security, operation, privacy, load, tests, Cloudflare, risks, and what the review
changed); the [appendix](f50-status-page-design-appendix-v1.md) and [appendix
2](f50-status-page-design-appendix-2-v1.md) (the one copy of every shape); [coverage](f50-status-page-coverage-v1.md) of
Statuspage's 174 features; [decisions D241 on](../../06-decisions/decision-log-phase-4-f50-v1.md).

Facts about today's monitor come from the [code survey](status-page-code-survey-v1.md). Outside facts carry a key such
as (D1-BATCH), listed in appendix 2 §K with URL and date. The build plan is the [status page
plan](f50-status-page-plan-v1.md), tasks from 1700. **Releases:** Preview, then Core, then R2 to R5 (appendix 2 §J).
Cloudflare's object store is always "the R2 store".

## 0. The design in one minute

1. The team writes in a **small admin server**. It keeps one SQLite file, email queue included.
2. On every change, and once a minute, the admin renders the page and **pushes plain files** to a store with another
   provider. Readers only ever touch those files.
3. The **monitor** writes a small file saying which checks are failing since when. The admin reads it once a minute,
   prepares a draft incident, and alerts the team. A person presses Publish.
4. If the admin is down, **the same command with `--without-admin`** writes to the public store directly. The admin
   takes the change in when it returns.

### 0.1 From nothing to a live page: five steps

1. **Make a store** with a provider your product does not use: a bucket that people can read at the page's address, such
   as `status.example.com`, and a key that can write to it.
2. **Take a small server** with Docker, away from your product too. Open ports 80 and 443, and point an admin name at
   it, such as `status-admin.example.net`.
3. **On the server, in an empty folder, run one command.** It asks for the store's key, tries the store and the address,
   and says what is wrong if something is. It writes `status.yml`, `compose.yml` and `.env`.

   ```sh
   docker run --rm -it -v "$PWD:/work" ghcr.io/stainlexhq/stainlex-status init \
     --page status.example.com --admin status-admin.example.net --store s3://acme-status
   ```
4. **Paste the line it prints.** It starts the containers and prints a sign-in link that works once.

   ```sh
   docker compose up -d --wait && docker compose exec status stainlex status sign-in-link --email <your address>
   ```
5. **Open the link.** One screen asks for the page's name and its components, one on each line. Press **Publish**. The page
   is live. (From Core on, the same screen can import a Statuspage page instead.)

The first version of this design needed eleven: the bucket, the server, `init`, editing `status.yml`, editing `.env`,
starting, the link, `doctor`, the page's settings, the first component, publishing. `init` now does the editing and the
checks, the certificate comes from the proxy in the compose file (CADDY), and name and components are one screen. **To
try it on a laptop,** start at step 3 with `--store ./page`; no bucket, server or name is needed.

Everything else can wait, and Home lists it: more people, alerts, the monitor, backups, a drill. **One planned downtime
then takes five actions:** Add downtime, a title, a component, a start, Schedule (§8.1). With one component it is
ticked, so four.

### 0.2 Where this departs from the direction in the brief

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
- **What the clock or the monitor starts waits until the admin has caught up** with its own store (§5.4). What a person
  does never waits.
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
| The public store refuses writes | The last good page | An alert at once. The admin shows "not published yet". Email about a person's update goes out after two minutes all the same (§10.2). Automatic steps wait (§5.4) | The next tick writes what is missing |
| The public store is down | The CDN's old copy for up to a day (`stale-if-error`, CF-EXP) | `status publish --to <other store>`, then change DNS | — |
| The CDN or DNS | Nothing | The same command, another name | The runbook; not automatic, on purpose |
| The admin's disk is lost | The page stays | `status restore`, on a new host | Public history newer than the backup comes back from `site.json` (§16.2) |
| Two people edit one incident | — | The second sees what the first wrote, with their own text kept, and chooses | — |
| A double click, a retried request | One update, one email | — | The change's own id (§4.2) |
| A rush of readers, or of sign-ups | The page, from the CDN | Post as always: sign-ups never hold up an incident (§4.2) | §18 |
| A setting or secret of one part is missing | — | That part is off and says so. It never stops another, and never `--without-admin` | `doctor` |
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
| `IStatusDatabase` | `readAll`; `writeBatch`, several statements, all or none; `backUp`, a whole and checked copy as bytes while others write | `node:sqlite`; D1 (R2) |
| `IPublishTarget` | read, write with a condition, list, delete | folder, S3 (and S3-compatible), Cloud Storage; the R2 store's binding (R2) |
| `IStatusMailer` | sends one message, says accepted, try later or never | SMTP; Cloudflare Email (R2) |
| `ISignInMethod` | starts a sign-in, returns who came back | OpenID Connect, GitHub, email link |
| `ITeamAlerter` | tells the team | Slack webhook, email; Teams (R2) |
| `IDnsLookup` | reads the TXT, name server and address records of a name, for `doctor` | `node:dns`; Cloudflare's own with M28 |

**No web framework and no UI framework (D254).** A handler takes a web `Request` and gives a `Response`, which Node 24
and Workers both have. A route table of plain data maps a method and path to a handler, a role and a rate limit; the
table is also what the security test walks (§15). Screens are HTML from the server with one small script. The admin has
twelve screens of forms and lists; a framework would add a build step and a supply chain, and save little.

**One new runtime dependency:** `openid-client` 6.9.1 (MIT; it brings `jose` and `oauth4webapi`, both MIT; OIDC-LIB).
`micromark` 4.0.3 with its GitHub extension (MIT) turns incident text into HTML and is already in our lockfile; it is
safe by default (MM-SAFE). `nodemailer` is already used by the monitor; task 1755 moves it, before Preview sends
anything, to a release at least seven days old, since several of its advisories are from this month ([raw 16
§6.2](../../99-method/raw/16-status-page-market-research.md)).

## 4. The store

### 4.1 One SQL schema, two hosts

- **Docker:** `node:sqlite`, in WAL mode with `synchronous=FULL`, so a saved incident survives a power cut (SQ-WAL). The
  file must be on a local disk; WAL does not work over a network file system (SQ-WAL). `doctor` checks.
- **Is it stable enough?** It is "release candidate" since Node 24.15.0 (N-SQL24) and 25.7.0, and still so in 26
  (N-SQL26). Not yet "stable". We accept it: it is SQLite itself behind a thin API, our pinned Node (24.22.2) and image
  (26.15.0) both have it, and only one adapter file touches it. `status serve` refuses a Node older than 24.15 with a
  clear message. The way out is `better-sqlite3`, behind the same port.
- **A database with a newer schema than the code** is refused before anything is written, with `Status/DatabaseUnusable`:
  a newer stainlex wrote it, so use that version or a newer one.
- **Cloudflare:** D1. It has no `BEGIN`, only `batch()`, which runs statements in one transaction, all or none
  (D1-BATCH). **So every write everywhere is one batch.** Code that runs on D1 also runs on SQLite, never the reverse,
  and the same contract tests run on both.
- **The only store of truth is this file.** Configuration that belongs to the host (addresses, keys) is in `status.yml`
  (appendix §B). Everything about the page is in the database and edited in the admin. No setting lives in both.
- **Several pages later.** What belongs to a page names it from the start, so R4 adds screens and does not rebuild
  tables. This and the subject of a notice (§10.2) are the only things built ahead of need.

### 4.2 One rule for every write

**Content writes** are everything a reader could see: incidents, downtime, components, settings, templates. Each carries
an id made when the form was opened (or by the API caller), and the page's revision it was based on. The first statement
of the batch inserts a row into `change`, whose `guard` column becomes NULL if the revision has moved. NULL is not
allowed there, so the whole batch rolls back.

```sql
INSERT INTO change (id, pageId, guard, ...)
VALUES (?1, ?2, (SELECT 1 FROM page WHERE id = ?2 AND revision = ?3), ...);  -- change, page, revision seen
UPDATE page SET revision = revision + 1 WHERE id = ?1;
-- the real work follows
```

Values are numbered (`?1`, `?2`) in every statement, since D1 has no named ones.

- **No lost update.** If someone else changed a *different* thing, the service reads again and retries by itself, up to
  three times. If it was the *same* incident, the person is asked.
- **No double submit.** The same id twice breaks the primary key. The second request gets the first one's result.
- **A complete audit log.** A content write without a log row cannot happen, because the log row lets it through.

**Nothing else reads or moves the revision:** sign-ups, leaving, sign-in, the queue, the monitor reader. So a thousand
sign-ups a minute during an outage cannot make one incident post retry. An owner's changes to people, keys and
subscribers get a log row too, with no guard.

Tried on Node 24.22.2 on 2026-12-28 with the appendix's schema: a repeated id and an old revision both rolled back, and
a sign-up in between did not disturb a content write.

### 4.3 What a component's status is

In Statuspage an update sets a component's status directly, so, by our reading, resolving incident A can turn it green
while incident B still says it is down. Here each open incident **claims** a status for each of its components, and the
shown status is the worst of: the open claims, an active maintenance's "under maintenance", and the status set by hand.
Resolving an incident gives up its claims. Every change of the shown status closes one row and opens the next in
`componentStatusSpan`, in the same batch. Uptime is computed from those rows (§8.4). What each incident claimed, and
when, is kept in `componentClaim`, so that a past incident or a corrected time can change the past spans.

## 5. Publishing

### 5.1 One pass

A pass runs right after a change and once a minute, in the admin and in the CLI alike:

1. **Read** `publish.json`: its serial number, the hash of every file, and its entity tag. Then list the store.
2. **Catch up** with `emergency/` (§5.4).
3. **Render** the current files. Rendering is a pure function: the same data gives the same bytes (P3).
4. **Write** what differs, in this order: assets, incident pages, history, feeds and `/api/v2`, `site.json`, then the
   front page and `summary.json`.
5. **Commit:** write `publish.json` with the next serial number, **only if its entity tag is still the one read in step
   1**.
6. **Delete** what the new `publish.json` no longer lists: a deleted incident's page and JSON at once, and every older `site/<hash>.json` at once,
   since a corrected or deleted text is still in it; old assets after a day; and emergency files that are taken in. Whoever reads
   the model finds the newer `publish.json` when it is gone; a command that reads the public address waits 31 seconds for it, as
   long as a CDN may keep the older one. The command line leaves the model it replaces to the admin, as it only adds to the page. A model that was never committed goes too, but only when it is more than a day old,
   so that a slow laptop never loses its own.
7. **Confirm:** write `live.json`, with the serial number and the time.

- **Current files** are the front page, open and planned events and those that ended in this pass, the latest `history`,
  `uptime`, feeds, `/api/v2` and `site.json`. Every pass that changes anything writes the current pages, with the new
  serial number inside. **Old pages** (past months, past incidents) are written only when they themselves change. Those
  that have left `site.json` stay, since an address never dies. The admin draws them again from the database when an
  incident changes, and when the store has lost them.
- **The next serial number** is the highest known plus one, or the present time in whole seconds since 1970, whichever is
  larger. So it is also above the numbers a writer cannot see: those of another writer's stopped pass, or those an
  emptied store or a restored database has forgotten. This needs clocks that are roughly right; with a wrong one the
  numbers a writer knows still only rise.
- **No two writers share a number,** not even within one second. Before it writes a page, a pass creates
  `passes/<serial>.json`, create-only, then reads `publish.json` again and starts anew if that has changed. The file goes
  when the pass has ended, or after an hour. Until then it tells every other writer that a pass is under way, or was
  stopped.
- **Stopped anywhere, run again.** Every pass compares the entity tags in the listing with those in `publish.json`, and
  publishes again when one differs. So a half-written store is mended by whoever comes next, not only by the writer that
  was stopped.
- **Two writers.** If step 5 is refused, someone else committed. Start again at step 1 and write all current files,
  because the two passes may have mixed. If the refused writer dies first, the next pass finds its files by their tags.
  After step 5, list `emergency/` once more; a file that this pass did not contain means one more pass. After five rounds,
  alert and wait for the next minute.
- **A write can land after its sender was killed** (corrected by task 1743, 2026-12-30). So a page replaces only the version its
  writer has seen in the listing: a late write is refused once a newer one is there. And "nothing changed" is said only when
  every file is the one `publish.json` lists and no other pass is open; else a new edition is written, front page included.
  *(Until then a pass left mixed files alone for a minute, as their writer might still be at work.)*
- **`site.json` is never overwritten.** Each version is stored under its own hash, as `site/<hash>.json`, before the
  commit, and `publish.json` names the live one. So a writer that lost the race, or died halfway, cannot spoil the base
  the next one starts from. These pages go on calling it `site.json`.
- **The CLI cannot draw old pages,** since `site.json` does not hold them. It copies their entries in `publish.json`
  over as they are, and deletes nothing.
- **Nothing changed:** one read, one list of the whole store, one write (`live.json`). A file with an entity tag we were
  not given is written again, and reported unless a stopped pass explains it. A file of our own layout that nothing lists
  and that is more than a day old is deleted, never one in `emergency/` or an owner's own, such as `robots.txt`. *(Until
  task 1736 the whole store was listed once an hour, which left mixed files up to an hour.)*
- **An old asset** stays for a day, and longer while a page written before it was dropped is still published: an old page
  loads the style it was drawn with.
- **The check on conditional writes.** S3 has `If-Match` and `If-None-Match` (S3-COND), the R2 store's S3 interface has
  both (R2-S3), Cloud Storage has generation conditions (GCS-COND). A store that ignores them would lose updates
  silently, so `init`, `doctor` and the first start **test** it with a probe file and refuse the store if the test
  fails.
- **A folder target** writes to a temporary name and renames. It is for a preview and for people with their own web
  server on another host.

### 5.2 What the reader's browser does

- Files are sent with `max-age=30, stale-if-error=86400`. A change is visible everywhere about a minute after the click.
  No cache purge is needed, so no CDN key is needed.
- **Each current page carries its serial number, and a small script compares it with `live.json` once a minute.** If
  `live.json` is ahead, it fetches the page again **every ten seconds until the page has caught up**, because the CDN
  may still hand out the old copy for half a minute. Then it swaps the content in place and announces it to screen
  readers.
- **It says so when it cannot know.** After three minutes behind, or a `checkedAt` older than ten minutes, or three
  failed reads, it shows "**This page may be out of date.** Last confirmed 14:02." If the last writer was the CLI it
  says "Updated by hand at 14:02. Automatic updates are paused."
- A past incident's page is final and does not ask.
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

`stainlex status incident open … --without-admin` runs on any machine with the store's address (`--store`, or
`status.yml`) and the store's key. It reads no other secret and minds no other setting, so nothing unrelated can stop
it. No server, no sign-in, no email.

**One rule covers every case: the page is what `site.json` holds, plus every file in `emergency/` that it does not hold
yet.** `site.json` lists the ids of the emergency files it contains.

1. The CLI writes its change as `emergency/<id>.json`, create-only. **This file is the record.** What follows is only
   display.
2. It reads the `site.json` that `publish.json` names (settings, components, 90 days of history, the 50 newest events;
   all public already), lists `emergency/`, and adds **every** file not in the list, its own and other people's.
3. It draws and commits as in §5.1. If someone else committed first, it starts again at 2. So two people with two
   laptops never undo each other.

**What a file says** (appendix §F). Which page it is for; the public id of its incident, chosen by the CLI,
so the address is final from the first minute; one of nine actions; and only the fields allowed for that action. The
API's body is not stored, since a note or metadata in it would be public. **Order:** by time, then by id;
a file's time is always later than all its writer had read. A late one is put in its place by time and the state is worked out again from the whole
timeline.

**When the admin returns, nothing automatic happens until it has caught up.** At a start, and whenever the last good
read of `emergency/` is more than five minutes old:

- **Waiting:** starting and ending downtime, reminders, automatic incidents, and email that was queued before a restart.
- **Not waiting:** whatever a person does now, and drafts and alerts to the team, which are not public. A draft for a
  component that a caught-up incident already covers joins it.

So downtime cancelled from a laptop at 21:50 does not start at 22:00 when the admin comes back at 22:05. Before a
waiting step runs, it is checked against the incident as it now is. If the store stays away, the team is told which
steps wait, and each has a "do it now" button.

**Taking in.** Each file goes through the same checks and the same write as an API call, with its id as the change id,
so it is taken in once. The file is deleted by the pass that contains it.

| The file | What happens |
|---|---|
| Fits | Applied |
| Does not fit the state (finish what is already finished) | Its text joins the incident's timeline; the state stays; Home shows a **conflict** |
| Cannot be read, or its incident is unknown | It stays in the store, and Home and an alert show it as a conflict, until a person adds it by hand or discards it |

Nothing is dropped silently, and nothing blocks the files after it. As built, the alert goes out within a minute of the pass
that found the conflict, from a loop of its own: publishing waits for no message to the team.

- **Subscribers are not emailed by the CLI,** which has no list, nor by the admin on its own afterwards, since hours may
  have passed. Home shows "2 updates were published without the admin. Subscribers were not told." with a button.
- **Version difference.** `publish.json` names the stainlex version that wrote it. If the CLI is too old to read the
  model, it stops and prints the exact `npx @stainlex/cli@<version> …` line to run.
- **Who may do it:** whoever holds the store's key, which already lets them replace the page. Keep that key somewhere
  that does not need the company's sign-in.
- **Not with Cloud Storage from a laptop.** `gs://` opens only where Google's own credentials are present, which is on
  Google's machines. `init` and `doctor` say so (`Status/StoreOnlyFromGoogle`) and advise S3 or the R2 store.
- **Rehearsal.** `--drill` does all of it except the change. It leaves only its time, in `drill.json` (appendix §F), which
  shows that the key may write. `doctor` reminds the team after 90 days without one.

Next: [part 2](f50-status-page-design-2-v1.md).
