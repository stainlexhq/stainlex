---
title: F50 status page design (v1), part 3 — public page, API, import, security, operation, load, tests, Cloudflare, review changes
version: 1
status: approved by the user 2026-12-29
milestone: M22 to M26 (Preview and Core)
---

# F50 status page design, part 3

This page ends the design of the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the self-hosted
replacement for Atlassian Statuspage in stainlex, an open-source SDK generator with an API monitor. Before it: [part
1](f50-status-page-design-v1.md) (§0 to §5) and [part 2](f50-status-page-design-2-v1.md) (§6 to §10). Shapes are in the
[appendix](f50-status-page-design-appendix-v1.md). Keys such as (CF-ROOT) are listed in [appendix
2](f50-status-page-design-appendix-2-v1.md) §K.

## 11. The public page

The approved look (2026-12-29) is in [F50 look v1](f50-status-page-look-v1.md), with its
[mockups](f50-status-page-mockups-v1/index.html). Where that page and this section differ, the look is newer; its §12
lists the differences.

- **Front page:** status sentence, open incidents with their full text, planned downtime of the next 7 days, components,
  past 14 days, feeds, and sign-up from Core on. During an incident the incident comes first; bars come last.
- **Other pages:** `/history`, one per month, `/uptime`, `/incidents/<id>`, a 404. Imported incidents keep their
  Statuspage ids, so old links to the team's own domain still open.
- **Links without `.html`** need no server rule on S3, Cloud Storage and the R2 store: the object's key is
  `incidents/<id>` with the type `text/html`. Only `/` needs the store or CDN to know its index file: CloudFront has a
  setting for the root alone (CF-ROOT), and the R2 store needs one rewrite rule. `doctor` opens the public address and
  says which piece is missing. HTML and JSON are not cached by Cloudflare unless a cache rule says so (CF-CACHE);
  `doctor` checks that too. Cloudflare also ignores `stale-if-error` while its Always Online setting is on ([raw 16
  §3.3](../../99-method/raw/16-status-page-market-research.md)). The setting cannot be seen from outside, so when
  Cloudflare answers for the page, `doctor` says to switch it off until the user confirms it once.
- **Uptime bars are cheap to draw.** A component's 90 days are one small SVG: one shape for the good days and one only
  for each other kind of day. Ninety elements each for 1,100 components would be 99,000. Each bar has a text form, and
  days link to their incidents. With more than 100 components, groups start closed; one with trouble is open.
- **JSON.** The eight documented `/api/v2` files and the two undocumented ones per incident and component, with every
  key the live Statuspage files have ([raw 15 §9](../../99-method/raw/15-statuspage-atlassian-research.md)). Fields we
  do not have, such as `tweet_id`, are `null`. Feeds keep their addresses. All open to other sites
  (`Access-Control-Allow-Origin: *`), which is a setting on the store; `doctor` checks it.
- **Embeds** (R2). `embed.js`, one small file with no dependency, reads `summary.json` and shows a banner while
  something is open, or planned within 24 hours. Position and four colours are attributes on the script tag. `badge.svg`
  is redrawn on each publish.
- **Accessible by design** (WCAG 2.2 AA): a word and a shape with every colour, one heading order, visible focus,
  changes announced politely, no motion, targets of 44 pixels. The team sets one colour, and none is
  refused: the shades in which links, buttons and text can be read are worked out from it (changed 2026-12-30).
- **Languages.** All fixed words come from one table; dates use the reader's locale. English in Preview and Core; the
  page's language is set on the root, and R4 adds others and a second text per incident. Text direction is not
  hard-coded, so right-to-left works later.
- **Look:** Preview has logo, favicon, headline, description, links, light and dark. Core adds the "powered by" switch, and one
  colour of the team that everything follows; the twelve of Statuspage stay out (changed 2026-12-30). Images are PNG, JPEG, WebP or ICO up to 1 MB. SVG is refused,
  because it can hold scripts.

## 12. CLI and API

**One API, in Statuspage's shapes (D252).** Preview has components, incidents and maintenances under
`/v1/pages/{page_id}/…`, with the same names, so that a team's scripts, and the agents that already know that API, need
a new address and key and little more. Core adds subscribers. Templates, postmortems, uptime, metadata and page settings
follow in R2. Import, export and the log are host commands and screens, not API, until then. It is the only API; a
second, prettier one would be twice the work and twice the attack surface. What Statuspage does not have (drafts,
cancel, extend, preview) is added beside it. Limits: 60 requests a minute per key, as theirs. Keys are shown once,
stored as a hash, have a scope (`read`, `write`, `admin`) and end within a year.

**The CLI** is a client of that API, `stainlex status …`, with `--format json` everywhere, stable `Status/*` codes, and
`--dry-run` on everything that writes. An agent guide, `docs/agents/status.md`, ships with Preview. Two rules for
agents:

- An agent's key is `write`, never `admin`. It can draft and publish incidents; it cannot export subscribers or make
  keys.
- `stainlex mcp` gets a `status` toolset in R2, under F47's existing access levels. `--without-admin`, `sign-in-link`
  and `restore` are never served as tools.

## 13. Import from Statuspage

The steps for a person are on [the move](../../04-migration/from-atlassian-statuspage-v1.md). [From Instatus](f50-status-page-instatus-import-v1.md) a second reader does the same. How it works:

- **One job in the admin,** started from the screen or by the host command. The Statuspage key is used in memory and never stored.
- **It reads first, into a staging table,** at one request a second, their limit. It can stop and continue. 25,000 subscribers take about four minutes, 50
  components' daily uptime 75 minutes ([raw 15 §11](../../99-method/raw/15-statuspage-atlassian-research.md)).
- **Then it shows a preview:** what will be made, what cannot be carried, what needs a choice. Nothing is live yet.
- **Then it writes in small batches,** each row under its Statuspage id.
- **Run again, it follows one rule:** *add what is missing, refresh what an import wrote and nobody has changed here since, touch nothing else.* `importedRow` keeps
  a hash of what was written, to tell the difference. An edit made here stays and is named in the report. Someone who left is never brought back. So the second run
  on the day of the switch is safe, and a third changes nothing.
- **Uptime totals** are stored for whole past days only (§8.4).
- **Subscribers from any other CSV** have the columns `email`, `components`, `confirmed_at` and `consent_source`. A row with both of the last two comes in as active,
  with that as its proof. A row without them is asked once to confirm. An owner may fill the two for the whole file, in words of their own ("staff list, told on
  joining"); that sentence and the owner's id are then the proof kept.
- Incident text arrives as a few allowed HTML tags and is turned into Markdown. Anything else is kept as visible text.
- The staging rows hold personal data and are deleted at the end, or after 7 days.

As built (task 1801, 2026-12-30): one request each 1.1 seconds, a minute's wait after a 420 or 429, five tries. An answer, and how far the import is, are one write,
so a stop costs the one request under way. Uptime is asked for 90 past days at once, and halved only where there was downtime: 1,100 components without any take
about 20 minutes, not the 27 hours of one request for each day. A maintenance that is not over is read by itself, since the list leaves out four of its switches.
People who never confirmed are counted, not read. Not read: the followers of one incident, audience users and groups, the embed's settings. A list that answers 403
is marked refused. All shapes: [raw 18](../../99-method/raw/18-statuspage-import-answers.md).

The preview as built (task 1802, 2026-12-30): one report for the screen and the command, with one line for each subject: it comes over, it waits for a named release
(`Status/NotYetHonoured`), or it stays (`Status/ImportIncomplete`). The screen leaves out what the account has none of. It names things, never people. The one
question, about email subscribers from before 2024-02-29, is there only when there are any; the answer is kept with the staging rows. **A page that only some people
may read is not imported** before R5, since everybody could read it here. Time zones may have Rails' names; `resolveImportZone` finds the IANA name, and without one
the page keeps its own.

Settings, components and uptime as built (task 1803, 2026-12-31): the page comes first, then groups, components and days, in batches of 100, each one row of the
change log. Without a page here, one is made under its Statuspage id. An empty text there clears none here, and one too long for the forms here stays behind, named.
The link colour is kept as it is; links get a shade that can be read when they are drawn. An image that cannot be fetched stops nothing and is named with its reason.
**A component's status is its own only while no open incident or running maintenance names it,** since theirs comes with them. One that is its own counts from the
component's last change, so an outage set by hand counts on the day of the import. Days without downtime are stored too: an incident typed in afterwards takes
nothing off at Statuspage. In `site.json` days next to each other with the same downtime are one entry with a `dayCount`, so nothing is lost for whoever writes
without the admin. When Statuspage hides an uptime, the record begins at the import. An outage set by hand that was over before the import on the same day is named
in the report: Statuspage gives only the length of it. On 2026-12-31 each figure of the trial page equalled ours to the last digit. For that, **today counts as a
whole day in every uptime figure** (changed 2026-12-31): at Statuspage 273 seconds took 0.32% off a day that was not over. Both cut off after two decimals.
UNCONFIRMED: how Statuspage counts a day of 23 or 25 hours.

Incidents, downtime and templates as built (task 1805, 2026-12-31): after the components, in batches of 50, each one row of the change log. What the components
showed is worked out once, after the last batch, so a stop before that is made good by running again. **Nobody is told, also not later:** updates count as told, the
three messages of a downtime are off, and the team gets no reminder of what came over; only when checks here still fail at a downtime's end is the team asked. A
state here follows from the updates, so an update dated after the one that decides gets that one's time: the example incident of every new page would be open again.
A maintenance that was completed before it could begin is `cancelled`. **What a component shows is what Statuspage shows:** each open incident claims what its
updates said, never worse than the component is now; when no incident explains its status, each open one that names it claims it. "Under maintenance" is claimed by a
maintenance alone. What nobody claims is the component's own. Incidents typed in afterwards claim nothing. HTML tags become Markdown: Statuspage's list, paragraphs,
lists and `code`; an image is a link. Any other tag stays as text. The postmortem of a maintenance stays behind and is named. A template that ends an incident starts
at "Monitoring", and is named. An incident without an update stays behind, and the preview names it.

Importing again as built (task 1807, 2026-12-31): `resolveImportDecision` compares what is here, what the last import wrote and what comes, in the write itself. The
note of what was written is in the same batch, so an import goes on after a stop, and a batch that changes nothing writes nothing. **One row** is a setting of the
page; of a component its texts and switches, its place, or its status; an incident or downtime with its updates and postmortem; a template. A downtime that began or
ended here at its time counts as changed here. What was set here before the first import, and a description typed here, stay. A past day has no note: only an import
stores one. An import marks what it claims itself (`componentClaim.isImported`); a day on which any other claim, or an imported incident changed here, had something
down keeps the record made here. **People from Statuspage go by the same rule:** whoever confirmed or chose here stays as they are, and whoever is gone stays away,
with a hash or without. A list from a file only adds. Each batch of incidents notes the components whose record is to be worked out again (`staleRecord`), and the
rebuild takes the note away.

Subscribers as built (task 1806, 2026-12-31): the statement that writes somebody looks for their hash in `suppression` itself. `confirmedAt` is the date of the list,
or at Statuspage the day they came. Whoever left there is kept as a hash, and taken out here when an earlier import had brought them; so too when a list with proof
had (decided 2026-12-31), whichever import was first; only whoever confirmed here themselves stays. `isOwn` in `consentJson` says that: a confirmation or a changed
choice here writes it, an import never does, and no wording of a file counts. The question of the preview is only about people who are not here yet. **The import
sends nothing:** who is to be asked is in `importedRow` (`waitingQuestion`), and a part of the tick asks 100 at a time once mail goes out, so that no incident waits
behind thousands. Then the row is `askedQuestion`, stays when the person goes, and no later import asks again. The preview counts by the very rules of the import, so
it also names who left here, who is here already and who was asked before. A CSV is read with commas, semicolons or tabs, in UTF-8 or UTF-16; a date that means two
days, or a component that is not on the page, leaves the row behind with its line. An owner stands for a whole file by `--owner`, `--consent` and `--confirmed-at`
together: a date too, since a restore compares it with the leaves.

Since the review (2026-12-31): the mail that asks looks for the hash once more, and a leaver at Statuspage takes a waiting question along. Nobody's choice widens: the export has `whole_page`, the API too, and whoever has nothing left of a choice hears of nothing and is named in the report. Whoever came back at Statuspage under a new id has not left. Every import holds the lease `import` and looks at the database only under it; `ImportSubscriberService.write` takes the lease of a caller who holds it. The preview counts with the answer that was given.

The screen and the command as built (task 1808, 2026-12-31). **The key is all a person gives.** `GET /v1/pages` says which pages it opens: the only one is taken, or the one that was imported before; else the person chooses. UNCONFIRMED: how that list gives its pages, so it is read until nothing new comes. A private page is refused there, before an hour of reading. The key is an argument of the reading alone: in no field, no row, no log, and no page. While a page is chosen it waits for ten minutes at most, and not longer than the session that gave it. A form with it is not kept over a sign-in, as every other form is. **The work goes on behind the answer** (`ImportRunService`), and how far it is stands in the staging rows, so a closed window, another owner and the command see the same. A server that stops while it reads needs the key again; one that stops while it writes goes on by itself when it starts. **While it writes, one lease is held over all of it, and a row `writing` keeps the page from being published until the incidents are here** (`isPublishingHeld`). That counts for ten minutes from its first stop, and for twenty while an import is at work, however often it is tried again: a page that never changes again would be worse. An import that reads everything afresh takes over when the stopped one began and stopped, and which rows were there before. A publishing pass looks once more when it has read the page, since listing a large store takes long. An incident that the team publishes ends it at once, and Home says that incidents may be missing. The lease is looked at before each batch. A restored database does not go on. At the end every staging row is deleted but one, `result`: the report, which holds no address and goes after seven days. The first import says all it brought; a later one what it added and refreshed, by name up to five and else by number, from the times in `importedRow`, so that it is whole after a stop too. It names what each step left for a person, what to do next, and the other pages of the account, which the box of the status hub looks up (H7). A list that a stopped reading had for more than an hour is read again. The screen always reads afresh, also when an import was stopped while it was written; the command uses a finished reading for an hour, so that `--dry-run` need not be paid for twice. It asks the one question as `--old-subscribers keep|ask`. Staging rows are also cleaned up when there is no page yet. While work goes on the screen loads itself again every ten seconds: only `/api` may call the server from a script (D264).

## 14. Integrations in later releases

One idea keeps these small. **R3 has one door in:** `POST /v1/pages/{page_id}/alerts`, a signed or keyed call that says
"this source, this thing, failing or fine". It feeds the same rules as the monitor (§6.4), so drafts, flapping and
maintenance behave the same for every source. PagerDuty (signed with `X-PagerDuty-Signature`, PD-SIG), Opsgenie, New
Relic and the others are each a small mapping onto it, and email automation is a mailbox in front of it. Slack and Teams
subscribers and webhooks are three more senders on the queue of §10.2. Signed webhooks reuse the monitor's Standard
Webhooks code, and check an address typed by a stranger: HTTPS, public IP addresses only, resolved once and used for the
call, no redirects.

**R5, private pages (D257).** Plain files cannot ask who you are. So a small stateless server, the **gate**, reads the
page model from a *private* store and draws the page with the same renderer, after removing what this viewer may not
see. The filter is applied to the model, before drawing, so page, feeds and JSON cannot disagree. It holds no database,
so it can run in two places. This page type is only as available as the gate, and the setup guide says so. SAML lives
only there and at team sign-in, in a package of its own, off by default: its Node libraries had critical holes in 2024
and 2025 (raw 16 §5.2), and the usual bridge calls its own SAML connector unmaintained and probably open to bypass
(DEX). It gets its own review.

## 15. Security

The three nearest projects have 24, 22 and 92 published advisories (raw 16). The admin is small so that it can be
reviewed.

| Threat | Answer |
|---|---|
| A forged request from another site | Reads never change anything. Every other request needs our own `Origin`, an acceptable `Sec-Fetch-Site`, and a token from the form tied to the session. OWASP calls the header check primary but not enough alone (OW-CSRF) |
| A stolen session | 256-bit random, only its hash stored; cookie `__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`; new at sign-in; owners can end it. `Lax` and not `Strict`, so that the alert's link opens signed in |
| Private text in an emergency file | Only the allowed fields of nine actions can be written there (§5.4); the CLI refuses the rest by name |
| Script in incident text, component names or imported data | Escaped everywhere; Markdown drawn with no raw HTML; links only `https`, `http` and `mailto`. The admin's policy is `default-src 'none'` with scripts only from itself, and `/api` alone may call its own host (D264); the public page has one in a tag |
| The team's own HTML and JavaScript (R4) | Drawn **only** on the public host, never in the admin; the preview is a sandboxed frame with no same-origin right. Admin and page must be different hosts, or the admin refuses to start. Owners only, and it is in the change log |
| Guessing and flooding | Limits per address, per account and per key; bodies of 256 KB at most (1 MB for images); time limits on every request |
| A made-up client address | `X-Forwarded-For` is believed only for the number of proxies in `trustedProxies`. `init` writes 1, for the proxy in its compose file; without the key it is 0. `doctor` warns when the header arrives and the number is 0, since then all sign-ups would share one limit |
| Reaching inside the network | Every address the server calls is in `status.yml`, which no screen can edit. **Two exceptions, both in the import:** Statuspage's API, at the fixed host `api.statuspage.io` and no other; and the page's images, at addresses Statuspage gives. Images follow the rules for a stranger's address: HTTPS, no private or link-local target, the resolved address used for the call, at most three redirects with each one checked again, 1 MB and 10 seconds at most. Webhooks (§14) are stricter and follow no redirect. *Since 2026-12-30:* a third exception, the addresses of linked status pages, by the rules of [the hub, H4.2 and H8](f50-status-page-design-hub-v1.md) |
| The monitor's feed is read by strangers | It names checks and hosts, so it must **never** be in the public store. `status.yml` with the history inside it is refused, and `doctor` also tries to read the feed without a key |
| A forgotten check | Each route's role is data. A route without one fails the build, and a test calls every route as every role |
| A second account through another provider | §9.3: a known person adds a method only while signed in |
| A leaked store key | It can deface the page and nothing else: no subscriber, no draft. Within an hour the admin finds files it did not write, writes its own again and tells the team. The key can then be replaced |
| Files planted in `emergency/` | The same as above: it needs the store's key. Each file is checked like an API call, never emails, and is shown to the team |
| Someone with the disk or a backup | They have the addresses. The host's disk encryption and a private store are the defence, and the guide says so |
| Dependencies | Three with an outside surface: `openid-client`, `nodemailer`, `micromark`. Versions are pinned and at least 7 days old |

**There is no application secret to lose.** Tokens are random and stored as hashes; sign-in state is a row. So a backup
is complete, and unsubscribe links from last year still work after a move.

*(Changed 2026-12-30, D270: this review follows the first release and no longer holds it back.)* **The gate before the first release:** a named person, not an agent, reviews the admin against this table with the test
results in hand, and signs. That is **before Preview,** since Preview already has accounts and can change a public page.
A second, shorter review of sign-up, the queue and the import follows Core (D271; it was to come before); R4's custom
JavaScript and R5's viewer sign-in have their own. This is a gate in the plan, not advice.

## 16. Operation by a small team

### 16.1 Every day: nothing

One tick a minute does it all: publish, read the monitor, time steps, queue, backup, clean-up. `/healthz` is true only
if a tick finished in the last three minutes. A part fails when it gives no sign for two minutes that it goes on; a publishing pass gives one
with each answer of the store, and a tick does not wait longer than 130 seconds for it. `heartbeatUrl` is called after each good tick, so an outside service
notices silence; the same idea as the monitor's. `status init` also writes a monitor check for the page's own address:
**watch the page too.**

**A part that is missing a secret or has a wrong setting is off and says so. It never stops the others.** Only the store
and the database can stop the server.

**`stainlex status doctor`** checks everything on one screen and says what to do: the store's conditional writes, public
address, index file, caching, cross-origin header, monitor feed age, mail login and daily limit, the SPF and DMARC
records of the sending domain, each store with its own key, whether the feed can be read without one, sign-in addresses,
backup age, last drill, shared providers, disk, clock. DKIM is checked from the headers of the test email (§10.2).

**As built (task 1774, 2026-12-29).** All checks run at once, each for 18 seconds at most. The page and the admin are
compared with the hosts in the feed by their name servers and by the network of their addresses (/24 or /48), since the
DNS tells no more. On the host an https `adminUrl` stands for the proxy that `X-Forwarded-For` shows to the running
server. Always Online is asked about each time: there is no place yet to keep the answer. A server counts as running only when
it answers, at `adminUrl` or at its own port on the host; what it last wrote to the store proves nothing about now
(corrected 2026-12-30). A full disk, a wrong clock and a check that could not be made have codes of their own (ruled
2026-12-30, appendix §H). A conflict of §5.4 that waits for a decision is an Error. The
check names of components are not in it yet. Mail came with task 1793 (2026-12-30): the login, SPF and DMARC, the daily limit, and
whether a test email has passed. A missing record is an Error and does not hold the mail back; only the test does.

### 16.2 Backup and restore

- `IStatusDatabase.backUp`, which is SQLite's own online `backup()` in `node:sqlite` (N-SQL24), every hour if something
  changed, to `backupTo`. Keeps 24 hourly and 14 daily. Each is opened and checked (`PRAGMA integrity_check`) before it
  counts. `backupTo` empty is a Warning on Home for ever.
- **Only `status restore <file>` starts a restore.** It needs the server stopped, and marks the database as restored. No
  comparison of numbers ever starts one. So an ordinary return after CLI writes, when the page is rightly ahead, is the
  catch-up of §5.4 and nothing else.
- **After a restore** the admin first takes back from `site.json` every public incident and update it does not know,
  then catches up with `emergency/`. So the page never goes back in time. An incident the database has and the page does
  not show was perhaps deleted since, or written in an old copy, so it waits for a person. Until an owner has looked, the
  clock, automatic incidents and email stay off, no API key works and only owners can sign in, since whoever was removed
  after the backup is back in it. Home shows the people and keys as the backup has them. Writing without the admin needs
  none of this. Downtime that the backup does not have comes back with its emails off, and Home names it (2026-12-31). **What components showed comes back too**, as claims by hand for all that no public event explains, since spans are worked out from claims again; imported days come back as days. Home names a component of which this is not possible: its uptime is not on the page and it was changed since, or an incident that the backup has open was ended and deleted. What the page showed more than 90 days ago, and of a component archived since, is lost.
- **Email that waited in the backup is not sent** (task 1789): the lost server has probably sent it since. `status restore` ends
  those notices and marks their deliveries `dropped`. How [each other kind](m25-proof-v1.md) is held, so that nobody gets it twice: §6 there.
- **An old database without that mark** (someone copied a volume by hand) is noticed: `publish.json` names the last
  content change an admin published by a mark of its own, and our change log lacks it, however high our revision is. The
  admin then publishes nothing, leaves the page as it is, and says on every screen that nothing saved now is published,
  and to run `status restore` on the file in place. This does not end by itself.
- **Leaving is never lost.** What an hour's gap can lose is sign-ups, drafts and team changes. Each leave is also
  written at once to `backupTo` as a keyed hash, and a restore applies those first.
  *As built (task 1809, 2026-12-30):* the note is the key `leaves/<page id>/<hash>-<time>-<reason>`, kept for ever; the store's
  outage delays it and never the leaving. Every start of a server reads the notes once; after `status restore` they are read
  every minute until an owner has pressed, and once more after it, and no email goes before that. A store that has none of the notes
  the backup knows of holds the email and warns. Whoever confirmed again after the time in a note stays. Without `backupTo` nobody can know, Home says so, and
  the press alone lets the email go.
- A nightly CI job restores a backup on an empty host.

### 16.3 Upgrades

`docker compose pull && docker compose up -d`. At start: back up, apply schema steps in one transaction, publish. A
failed step rolls back, and the server says which version to go back to; the page is not touched. Schema steps only add
within a release line. The page keeps its last look until the new version's first pass, so a bad template shows in
`doctor`'s preview first.

What is deleted is overwritten at once (`secure_delete`), since a backup copies free pages too. A file that is not marked
is written anew once (`VACUUM`), after its copy and before the steps, while the server does not listen yet: 3.5 seconds for
210 MB. `user_version` 1 marks it, as 0.5.1 did. Without room for that the server
starts all the same, and says so in the log.

### 16.4 How long things are kept

| What | Kept |
|---|---|
| Public history | For ever; the front page and `site.json` hold 90 days |
| Per-person delivery rows, and notices about one subscription | 30 days from the notice, then only counts |
| Unconfirmed sign-ups, import staging | 7 days |
| Quarantined | 90 days |
| Change log | 400 days, then exported or dropped |
| Addresses of the abuse limits (hashed) | 24 hours |

## 17. Privacy

The team that runs the page is responsible for the data; stainlex never receives it (P8). This is help, not legal
advice.

- **Little:** an address, chosen components, when and how the person agreed. No name, no open or click tracking, no IP
  address.
- **Proof:** time, wording and source of consent, or "imported from Statuspage, created on …" (GDPR-7).
- **Rights:** find, export and delete one person, by an owner, in one screen. One link gives the person the same.
- **Logs** hold a subscriber's id, never the address. A lint rule forbids passing an address to the logger, and
  acceptance 21 looks for one.
- **Backups** keep a deleted person for up to 14 days. The guide says to put that in the privacy notice.
- **The public page** sets no cookie and calls no other company.

## 18. Load, worked out

Target: 100 checks a minute, 1,100 components, 25,000 subscribers, 10 incident updates in an hour, 100,000 readers in
ten minutes.

| Question | Sum | Answer |
|---|---|---|
| Files per incident update | front page, incident, month, latest history, uptime, 8 JSON, incident and component JSON, RSS, Atom, `site`, `publish`, `live`; other open events' pages | about 20 writes, 32 at a time: a few seconds at worst |
| Writes when nothing happens | 1 `live.json` and 1 list a minute; a list has 1,000 files a page, so 3 at 2,500 files | 86,400 a month, or 172,800; the R2 store's free part is 1 million (raw 12 G9) |
| From click to reader | publish, plus 30 s in the CDN, plus 30 s in the browser | about 60 to 70 s; an open page within a minute of the CDN having it |
| Sign-ups in a rush | 500 confirmations an hour at most (§10.1), none of which touches the page's revision | Incident posts are not slowed |
| Readers | 100,000 in 600 s | 167 page views a second, then 1,667 `live.json` a second from open tabs. All from the CDN |
| Reaching 10,000 by email | 10,000 / 10 a second | 16 min 40 s. At 50 a second 3 min 20 s. Statuspage's own largest plan, 25,000: 42 minutes at 10 |
| A busy incident | 10 updates in an hour, 10,000 people, at 10 a second | 36,000 in the hour and at most 10,000 after it, instead of 100,000, because the newest wins |
| Database size | 10,000 people and one notice to all: 4 MB on disk (measured) | with 40 updates a month at about 150 bytes a row, some 60 MB, cleaned after 30 days |
| Front page size, 1,100 components | about 350 bytes each | 539 KB, 16 KB compressed (measured by [1743](m23-proof-v1.md)). **Budget: 100 KB compressed and 1 MB raw,** since what travels counts (ruled 2026-12-30) |
| Feed | 100 checks x 150 bytes | 15 KB a minute |
| Memory | one Node process, the database is read by query | **Budget: 256 MB** |
| D1 writes, on Cloudflare | 10,000 people x about 6 rows x 40 | 2.4 million a month of 50 million included (D1-PRICE) |

*(2026-12-31: [the load proof](f50-load-proof-v1.md) has a measured figure for each row but the readers and D1, and what does not hold.)*
Rows marked "budget" are limits that a test holds, not measurements. Row sizes are estimates until M23 measures them.

**What gives way first?** Email. Not our queue but the provider's rate and daily limit. §10.2 is built around that.

## 19. Tests

- **Rules** (states, impact, uptime, confirm and flapping, time zones): unit tests, and random sequences checked against
  the invariants "one open thing per component", "published never goes back", "one update, at most one notice per
  person".
- **Both databases** run the same contract tests: `node:sqlite` for real, and D1 in Cloudflare's local runtime.
- **Publishing** is stopped after each write in turn; two publishers are run against each other in every order.
- **The schema:** every kind of row the clean-up deletes is deleted in a test, with all its neighbours present, on both
  databases. Three such deletions failed in the first version (§22, 8).
- **Emergency, end to end, on every pull request:** start, publish, kill the container, publish with `--without-admin`,
  start, check once in the admin and on the page. The same with two CLIs at once, in every order of their writes; with
  downtime cancelled while the admin was away; with a file that does not fit; and with `status.yml` holding only the
  store and every other secret unset. Against a store that supports conditions, and one that ignores them, which must be
  refused.
- **Email** against the loopback SMTP server the monitor's tests already have, made to refuse, stall, limit and
  disconnect; and with the public store down.
- **The monitor link** against recorded feeds: an outage, every other run failing, a failure that outlasts maintenance,
  a feed that goes quiet and returns.
- **The page's script** against a CDN that keeps the old page for 30 seconds after `live.json` moved.
- **Sign-in** against a fake issuer: wrong `hd`, wrong tenant, pending GitHub member, replayed state, changed issuer,
  and a known email arriving through a second provider.
- **Shapes:** `/api/v2` against the key lists in raw 15; feeds and the calendar against validators.
- **Security:** every route as every role; hostile text everywhere text is accepted.
- **People:** keyboard and screen reader, a phone in the hand, and the setup guide followed by someone new, with a
  clock.

## 20. Docker first, then Cloudflare

It ships as `ghcr.io/stainlexhq/stainlex-status`, one container and one volume, with a compose file that adds the
monitor and a proxy for TLS. It is built from the same npm package as the monitor's image. Cloudflare, in release R2,
swaps adapters; the rules, screens and files are the same code.

| | Docker | Cloudflare |
|---|---|---|
| Database | SQLite on a volume | D1, 10 GB on the paid plan (D1-LIM) |
| Clock | a timer in the process | a Cron Trigger each minute; 15 minutes at most per run (W-LIM) |
| Page | any store and CDN | the R2 store with a custom domain, one rewrite rule, one cache rule. **No Worker in front of the page** |
| Email | SMTP | Email Sending, still in beta, paid plan only, a daily quota that starts low; it allows the unsubscribe headers (CF-MAIL). 600 messages a run at 10 a second; 6 connections at once, 10,000 calls a run (W-LIM) |
| Backup | hourly to a store | the same export, daily; D1 can also go back 30 days (D1-LIM) |
| First owner, sign-in link | `docker compose exec` | the CLI, writing the link row through Cloudflare's own API with the user's key |
| Without the admin | the store's key | the same command, with the R2 store's S3 key |
| Monitor | the store it already writes | the same; a monitor that keeps history in D1 must move it to the R2 store, which the CLI and Docker can read too |

Use it when the product does **not** depend on Cloudflare. Otherwise the page and the product fail together.

## 21. Risks

**The biggest risk is not technical: it is that the team finds out during the outage** that the mail limit is 200 a day,
the store's key is in a vault behind the broken sign-in, or nobody knows the command. Hence `doctor`, the drill, and a
setup that uses the emergency door on day one. Next: the admin is the first code in this repo with accounts and personal
data (the review gate); `node:sqlite` is not yet "stable" (one adapter); Statuspage's API can change while we follow it
(recorded shapes, and the import works from its CSV files too).

## 22. What the first review changed (2026-12-28)

All findings were accepted; two with a limit, given in the row. Most fall under three rules: *the page is `site.json`
plus every emergency file it lacks*; *what the clock or the monitor starts waits until the admin has caught up*; *a
broken part is off and never stops another*.

| # | What changed | Section |
|---|---|---|
| 1 | `site.json` lists the emergency files it holds; every CLI adds all the others, and looks again after committing. `site.json` itself is stored under its hash, so a lost race cannot spoil it | §5.1, §5.4 |
| 2 | Automatic steps wait for the catch-up, at start and after losing the store. Limit: drafts and team alerts go on, since they are private and are needed most in an outage | §5.4 |
| 3 | Emergency files: what was seen, final public id, order, nine actions with `finishDowntime`; a misfit becomes a visible conflict | §5.4, appendix §F |
| 4 | Only `status restore` starts a restore; an old database without the mark publishes nothing | §16.2 |
| 5 | `--without-admin` reads only the store's address and key; elsewhere a missing secret switches off its own part | §5.4, §16.1, appendix §B |
| 6 | Email goes out after two minutes even if the store is down | §10.2 |
| 7 | Serial number in the page, retry until it matches, and a warning if it does not | §5.2 |
| 8 | Span key dropped; children deleted with their incident; the signal cleared; reminders keyed by their due time. Tested again with deletions | appendix §A |
| 9 | Silence then passes starts the clear time; the rule acts on the state; 4 failures in 10 runs also confirm | §6.4, appendix 2 §I |
| 10 | Whole days only | §8.4, §13 |
| 11 | The CLI copies old entries over; `--to` says how many old pages the new store lacks | §5.1, appendix §C |
| 12 | Only content writes read or move the revision | §4.2 |
| 13 | A notice has a subject: incident, component or subscriber | §10.2, appendix §A |
| 14 | Withdrawn to resolved, imported downtime in any state, emergency start and finish | appendix 2 §I |
| 15 | A delete step, and an hourly sweep | §5.1 |
| 16 | Allowed fields per action, not the API's body | §5.4, appendix §F |
| 17 | One match by verified email, only for a person with no method yet; later methods are added while signed in | §9.3 |
| 18 | `init` writes `trustedProxies: 1`; `doctor` checks | §15, appendix §B |
| 19 | Missing and doubled local times; no reminder within 60 minutes of another message | §8.1, §8.2 |
| 20 | The test email checks DKIM over both headers, and sending waits for it | §10.2 |
| 21 | Four columns with proof or a question; one rule for a second import | §13 |
| + | `doctor` and Cloudflare's Always Online | §11 |
| 22 | Preview before Core; 19 rows moved to R2; five steps to a live page. Limit: plain templates and postmortems stay in Core, because the import brings them | §0.1, appendix 2 §J, [coverage](f50-status-page-coverage-v1.md) |
