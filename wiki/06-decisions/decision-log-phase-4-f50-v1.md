---
title: Decision log — phase 4, F50 (status page)
count: 31
date: 2026-12-31
---

# Decision log — phase 4, F50

The decisions for F50, the **stainlex status page** ([F50](../02-spec/f50-status-page.md)): a self-hosted replacement
for Atlassian Statuspage in stainlex, an open-source SDK generator with an API monitor. The design is [part
1](../07-implementation/phase-4/f50-status-page-design-v1.md) [part
2](../07-implementation/phase-4/f50-status-page-design-2-v1.md) and [part
3](../07-implementation/phase-4/f50-status-page-design-3-v1.md).

**D241 to D244 were ruled by the user on 2026-12-28 and are not open.** **D245 to D261 were
approved by the user on 2026-12-29** with the build plan, the order R2 to R5, SAML as a later option and the names of
design appendix 2 §L; the security reviews (D260) go to an outside reviewer. D262 was ruled by the controller. An independent review of 2026-12-28 found the design sound and asked for changes; they are in the entries
below and listed in design §22. D240 is not part of this log: it belongs to a fix that ships in 0.4.3.

## Ruled by the user, 2026-12-28

### D241 — Built for Docker and for Cloudflare; Docker first

The public page is plain files that any CDN or object store can serve, so it stays up when the team's servers are down.

**Options.** Docker only; Cloudflare only; both, Docker first. **Why both.** Teams differ in where they may run things,
and a page must not live with the product's own provider. Docker first, because it is the monitor's main form today.

### D242 — The monitor drafts, a person publishes; automatic is a switch per component

**Options.** Always automatic; never; draft by default with a switch. **Why.** Atlassian advises against full
automation, and other vendors sell it. A false public outage costs trust, a late one costs more; the switch lets a team
decide where each risk is worse.

### D243 — Four ways for the team to sign in

Google, held to the company's domain; GitHub, held to an organisation or team; Microsoft or Okta, and any OpenID Connect
provider; and an email link.

**Options.** One provider; passwords; a proxy in front; these four. **Why.** Each team already has one of them, and no
password is stored.

### D244 — Release by release, with every feature planned now

First the core: public page, incidents, scheduled downtime, team sign-in, monitor link, email and RSS subscribers,
import from Atlassian. Then the rest of Atlassian's premium and enterprise features.

**Options.** Everything at once; core only; core, then the rest. **Why.** A team can move early, and nobody has to guess
whether its feature will come.

## Proposed

### D245 — F50 joins phase 4 and does not hold back v1.0

**Options.** (a) Phase 4, beside the Studio and the language server, outside the v1.0 count; (b) phase 4, required for
v1.0; (c) a phase of its own. **Proposed: (a).** It shares no code with the Studio, and v1.0 is about SDKs. Signing in
to a server the team runs itself is not an account with stainlex, so P8 and the non-goals stand, as they do for the
Studio. **Cost if wrong.** Low: a line in the build order.

### D246 — One SQL schema: `node:sqlite` in Docker, D1 on Cloudflare; every write is one batch

**Options.** (a) this; (b) `better-sqlite3`; (c) Postgres, as the Studio; (d) files in the bucket and no database.
**Proposed: (a).** No extra service or native module. D1 has only all-or-nothing batches, so writing that way everywhere
gives one code path. Only writes a reader could see check the page's revision, so sign-ups never hold up an incident.
(c) is a second thing to run at 3 a.m. (d) cannot hold subscribers safely or send a queue. `node:sqlite` is a "release
candidate" and not yet "stable"; it needs Node 24.15. **Cost if wrong.** Low: one adapter, with (b) behind the same
port.

### D247 — The public store holds only public things; publishing repairs itself

One bucket, all of it safe to read. Each file is replaced whole, details before the front page, and a conditional write
names what is live, with a serial number that the pages carry too. What is no longer named is then deleted. A pass that
is stopped or meets another writer is run again.

**Options.** (a) this; (b) a new folder per publish and a pointer; (c) a private bucket beside the public one.
**Proposed: (a).** (b) is atomic across files but needs a rule or server in the reading path. (c) adds a second thing to
set up wrongly. **Departs** from "atomic" in the brief: atomic per file. **Cost if wrong.** Medium: (b) can be added in
the publisher without touching the pages.

### D248 — Writing without the admin is the same command with `--without-admin`

The page is `site.json` plus every file in `emergency/` that it does not hold yet. The CLI adds a create-only file and
draws the page from that rule, so several people can write at once. When the admin returns, whatever the clock or the
monitor would start waits until those files are taken in; a file that does not fit becomes a visible conflict. The admin
never emails by itself afterwards.

**Options.** (a) this; (b) a separate emergency tool; (c) edit the bucket by hand; (d) a second admin. **Proposed:
(a).** Amazon's backup tool of 2020 was slow because people did not know it. **Cost if wrong.** Low.

### D249 — The admin reads the monitor's store; components name their checks in the admin

**Options.** (a) read a small feed file once a minute; (b) signed webhooks from the monitor; (c) one process for both.
And for the mapping: in the admin, or in `monitors/config.yml`. **Proposed: (a), in the admin.** A lost webhook leaves
an incident open for ever. A mistake in `config.yml` would silence the team's alerts. **Needs** the monitor changes of
M22. **Cost if wrong.** Medium: (b) can join as a faster second way.

### D250 — Failures are confirmed by time, and a component has one open incident at most

Two failing runs in a row at least 2 minutes apart confirm, and so do 4 failures in the last 10 runs; 5 minutes without
a failure clear; a failure within 30 minutes reopens. The rule looks at the state each minute, so a failure that
outlasts its maintenance still opens. After a person's update the automation keeps its hands off. Three automatic
incidents a day on one component, then drafts. Emailing subscribers from an automatic incident is a second switch, off
by default.

**Options.** Counts of runs; time; only what the monitor says. **Proposed: time, with one count** for a service that
fails every other run, since runs slow down in an outage. **Cost if wrong.** Low: two numbers per component.

### D251 — Incidents claim a status; uptime follows the public status with Statuspage's formula

A component shows the worst status that any open incident, maintenance or person claims for it. A published draft counts
from the first failure.

**Options.** (a) this; (b) the last update sets the status, as we read Statuspage; (c) uptime straight from the checks.
**Proposed: (a).** (b) turns a component green while another incident still holds it. (c) would show the public an
outage that nobody has published, against D242. **Cost if wrong.** Medium: figures would have to be worked out again.

### D252 — One API, in the shapes of Statuspage's

**Options.** (a) Statuspage's Manage API shapes, with additions; (b) our own; (c) both. **Proposed: (a).** Scripts and
agents move by changing an address and a key. (c) doubles the work and the attack surface. It grows with the releases:
components, incidents and maintenances in Preview, subscribers in Core, the rest from R2. The price is their snake_case
and some odd shapes. **Cost if wrong.** Medium: (b) could be added later, never removed.

### D253 — The first owner and the emergency sign-in are the same host command

`status sign-in-link` prints a one-time link and needs only the database file.

**Options.** (a) this; (b) an owner's address in the configuration; (c) the first visitor; (d) a password form that a
variable switches on. **Proposed: (a).** (b) still needs a provider or mail to work. (c) is a race. (d) keeps a password
nobody uses. A new person starts as a reader. A second sign-in method is added by the person while signed in, never
matched by email alone. **Cost if wrong.** Low.

### D254 — No web framework and no UI framework

Handlers take a web `Request` and return a `Response`; screens are server-drawn HTML. One new dependency:
`openid-client`.

**Options.** (a) this; (b) Hono; (c) Vue or React for the admin; (d) Better Auth for sign-in. **Proposed: (a).** Twelve
screens of forms. (b) is reasonable and small, and is the way out if our own routing grows. (d) has 49 published
advisories. **Cost if wrong.** Low for (b), high for (c), which is why it is not first.

### D255 — Two ports: the admin, and the subscriber links

**Options.** One port; two ports in one process; two processes. **Proposed: two ports, one process.** The admin can sit
behind a VPN while mail programs still reach the leave link. **Cost if wrong.** Low.

### D256 — Email is a queue in the same database, sent by SMTP

A person who has not yet got the first update gets only the second. After a crash up to five people may get one message
twice, and nobody is skipped. A provider's refusal stops the whole queue and tells the team. A notice may be about an
incident, a component or one subscriber, so later channels use the same queue. Email waits for the page two minutes at
most.

**Options.** (a) this; (b) a queue server; (c) the provider's own list feature. **Proposed: (a).** 10,000 people at 10 a
second take 17 minutes. (b) is another service. (c) ties us to one vendor and gives it the list. **Cost if wrong.**
Medium.

### D257 — Private and audience pages come from a small gate; SAML is separate, optional and last

**Options for the page.** (a) a stateless gate that filters the page model before drawing; (b) the admin serves them;
(c) one set of secret files per group. **Proposed: (a).** (b) puts readers on the admin. (c) leaks with one link.
**Options for SAML.** Build it with `node-saml` in a package of its own; only document a bridge; leave it out.
**Proposed: build it in R5,** as the user wants the enterprise features, with a security review of its own. **Cost if
wrong.** High for security, which is why it is last and off by default.

### D258 — The order: Preview, Core, R2 Cloudflare, channels and comforts, R3 integrations and metrics, R4 teams and look, R5 private pages

**Options.** This order; private pages earlier; channels before Cloudflare. **Proposed: this.** Each release stands
alone. R2 serves the most teams that cannot yet move, and holds what was taken out of Core (D261). R5 carries the most
risk. **Cost if wrong.** Low: no release needs the one before it, except Core, which needs Preview.

### D259 — Confirmed subscribers are imported without asking them again

Unconfirmed ones are left behind; people who left are remembered as a hash. People added before 2024-02-29 may never
have confirmed, so the team chooses. A row of any other CSV needs a date and a source of consent, or is asked once. A
second import adds what is missing and refreshes only what nobody has edited here.

**Options.** Ask everyone; ask nobody; this. **Proposed: this.** The company stays the one responsible; only its
supplier changes. Asking everyone loses most of the list. **Cost if wrong.** Medium, and legal: the guide tells teams to
take their own advice.

### D260 — A named person reviews the admin's security before Preview ships, and again before Core

*Changed by [D270](#d270--the-status-page-is-released-before-the-outside-review-and-without-the-walk-by-a-person) on 2026-12-30: the first review follows the release.*

**Options.** Agents' reviews only; a person on the team; an outside reviewer. **Proposed: a person, outside if
possible,** with design §15 as the list. Preview has accounts and can change a public page; Core brings personal data.
It is the first code here with accounts and personal data, and the closest projects have dozens of advisories. The same
again before R4's custom code and R5. **Cost if wrong.** High.

### D261 — The user's core list ships as Preview and then Core, and nothing else is in either

Preview: the page, incidents, downtime, sign-in, the monitor link and RSS. Core: email subscribers, the import from
Atlassian, and what the import brings (templates, postmortems, colours). Not on the user's list and not needed to run
the page, so moved to R2: the embed and badge, the calendar file, uptime corrections, template folders and ready-made
texts, taking back a postmortem, bulk subscriber tools, and the API beyond components, incidents, maintenances and
subscribers.

**Options.** One Core of 109 features; Preview and Core. **Proposed: two steps,** on the controller's ruling after the
review. A team can run a real page two milestones earlier, and the riskiest part, personal data, comes after the base
has been used. **Cost if wrong.** Low: the pieces are the same, only the order changes.

### D262 — Eleven rulings on what the build plan found open

Ruled by the controller on 2026-12-28. The build plan listed the points in its
[§8](../07-implementation/phase-4/f50-status-page-plan-v1.md); the design and the tasks are corrected.

| Point | Ruling | Why |
|---|---|---|
| X-1 | One fixed set of variables per store: `STAINLEX_STATUS_S3_*`, `STAINLEX_STATUS_BACKUP_S3_*`, the monitor's own `STAINLEX_MONITOR_S3_*`; unset means the standard AWS credentials | Three stores, three owners, and no new key to learn |
| X-2 | `gs://` only where Google's own credentials are present, said plainly | A key file is one more secret to lose; S3 and the R2 store do the job |
| X-3 | A test seed for M23's proof | A command only a test needs is not a feature |
| X-4 | One nullable column on the incident for the reminders sent | A restart must repeat nothing |
| X-5 | Host names in the monitor's feed, never paths or queries; the feed is never public | `doctor` can then see a shared provider |
| X-6 | The missing routes are in appendix §D with role, limit and scope | The security test walks that table |
| X-7 | Two named exceptions for the import: a fixed host, and address rules for images | A rule with silent exceptions is not a rule |
| X-8 | `backUp` on `IStatusDatabase`, and one small DNS port | The neutral packages stay free of `node:` |
| X-9 | Slow means that only response-time assertions failed; it shows as degraded performance | It is what the check itself says |
| X-10 | A D1 table for daily figures, one row per group of checks, location and day | It stays far under D1's limits |
| X-11 | `nodemailer` moves before Preview sends anything | This month's advisories |

**Cost if wrong.** Low for all but X-1, whose names users will have in their `.env`.

### D263 — The approved look, and custom CSS and HTML in Preview

Ruled by the user on 2026-12-29. After a first round that looked amateur, the user chose direction A of two: the status
page and its admin follow stainlex.dev's own design system, dark first, with an equal light theme. The user also asked
that custom CSS and HTML can override anything.

- **Custom CSS and a custom HTML header and footer move from R4 to Preview** (tasks 1781 and 1782). Custom JavaScript
  stays in R4 with its own review.
- **The HTML takes no scripts,** event attributes, frames or forms. It is refused with the reason, not cleaned quietly. It
  is only ever part of the public page, whose host is never the admin's.
- **The names a style may rely on are a promise,** listed in the look guide, and change only with a major version.

**Options.** Settings only; CSS; CSS and HTML; everything at once. **Cost if wrong.** Medium: published names are hard to
take back, and HTML from an owner is one more thing for the review of D260.

### D264 — The API's documentation is a page of the admin

Asked for by the user on 2026-12-29, "so that anyone can easily look at the docs", with a look at security. Ruled by the
controller (task 1783).

- **It is in the admin, for every signed-in person,** and nowhere on the public status page, which would tell everybody
  where the admin is. The same reference, with placeholders for addresses, is in stainlex's public docs.
- **There is one OpenAPI document.** The page, the download and the public docs are made from it, and a test compares it
  with the route table and with real answers. No viewer such as Swagger UI: nothing is loaded from another host.
- **Reading calls can be tried with a key that the person pastes.** The key stays in the field: it is not stored, not in an
  address and not in a form that is sent. The call goes out without the session, so it can do what the key may do and no
  more. Calls that change something are only copied, because this is a live page.
- **The Content-Security-Policy of `/api` gets `connect-src 'self'`,** without which no script may call anything. Every
  other page keeps the policy it had. The security evidence (1775) lists it.

**Options.** Public docs only; Swagger UI; keys made on the page; trying writes too. **Cost if wrong.** Low: the page can
go without a change to the API.

## The status hub, accepted by the user 2026-12-30

Asked for by the user on 2026-12-30, for Core. **D265 to D269 were
accepted by the user on 2026-12-30** with the mock-ups, as proposed. The user named the screen "Status hub". Design:
[the hub](../07-implementation/phase-4/f50-status-page-design-hub-v1.md); research: [raw
17](../99-method/raw/17-status-hubs-research.md).

### D265 — A hub is a list on any page, not a kind of page

A page may list other status pages. If it has no components of its own, its headline is about the list, and it is a
hub.

**Options.** (a) this; (b) a page type of its own; (c) waiting for several pages in one admin (R4). **Proposed: (a).**
One screen serves twenty products and three suppliers. (c) would leave out every page that is not in the same admin.
**Cost if wrong.** Low: a type can be added on top.

### D266 — The admin reads the pages once a minute; readers never call another host

**Options.** (a) the admin, into the page's files; (b) the reader's browser, as Atlassian's hub does; (c) both.
**Proposed: (a).** The page stays plain files, and 20 companies do not learn who reads it. The price: while the admin
is down nobody reads, and the hub says so for every line. **Cost if wrong.** Medium: (b) would need a script and a
looser security policy.

### D267 — What was not read is never shown as working

After five minutes without a good read a line says "No information" and since when. The headline says "all" only when
every page was read and is well. A page written without the admin shows no state at all. **Options for the time.** 2,
5 or 15 minutes. **Proposed: 5:** five tries. **Cost if wrong.** Low: one constant.

### D268 — `/api/v2` only, and nothing of another page but its state

Any page that serves Statuspage's `/api/v2` files can be listed; everything else is a link without a state. The name
is the team's. Titles of incidents, descriptions and logos of another page are never shown. **Options.** Titles too; a
reader for each vendor. **Proposed: neither.** Another company's words on the team's page are a risk, and each format
is a promise. **Cost if wrong.** Low: both can be added.

### D269 — Mail about listed pages comes after Core

Whoever signs up at a hub gets the hub's own news, and the form says so. Mail when a product's state changes is R2.
Only the subject of a notice is made ready now. **Options.** (a) this; (b) in Core. **Proposed: (a).** (b) needs a
choice for each person and a limit against flapping, and the queue it stands on is being built. **Cost if wrong.**
Low: an added table and one more notice.

### D270 — The status page is released before the outside review, and without the walk by a person

Ruled by the user on 2026-12-30. It changes D260 for the first release.

- **Gate G3 no longer holds the release back.** A named person, never an agent, still reviews the admin's security
  (task 1779), after the release. Each finding gets a test that fails first, and goes out in a fix release.
- **Users read it before they put the admin on the internet:** that AI agents wrote the code, that automated tests check
  it, that no outside person has reviewed its security yet, what to do until then, and how to report a problem in private.
  It is in the README, the quickstart, the hosting guide, the sign-in guide and the page for agents.
- **The walk with a screen reader (task 1776) is waived for the release.** Wherever we speak of accessibility, we say that
  it was checked by automated tests against WCAG 2.2 AA and not yet tried by a person with a screen reader.
- **What stays:** the outage drill (G2) comes before the release. The second review before Core (G4) is not changed.
  *(Changed by [D271](#d271--06-is-released-before-an-outside-person-has-reviewed-the-security) on 2026-12-31.)*

**Options.** Wait for a reviewer; release and say nothing; release and say it plainly. **Cost if wrong.** High: somebody
could get into an admin that a review would have closed. The advice to keep the admin behind a VPN or an identity proxy
makes that less likely, and only for those who follow it.

### D271 — 0.6 is released before an outside person has reviewed the security

Ruled by the user on 2026-12-31. It does for Core what D270 did for 0.5, and changes D260 and gate G4.

- **Gate G4 no longer holds the release back.** A named person, never an agent, still reviews sign-up, the queue, the import and
  the hub's reads of other hosts (task 1813), after the release. Each finding gets a test that fails first, and goes out in a fix
  release.
- **Users read two things before they use it,** in the README and in the guides about hosting and email: that no outside person has
  reviewed the security yet, and that from 0.6 on the server stores the addresses of subscribers, also in its backups for up to 14
  days after somebody has left. The guide about privacy says what is kept of whom.
- **What stays:** no other gate of the plan is changed by this.

**Options.** Wait for a reviewer; release without emails and the import; release and say it plainly. **Cost if wrong.** High, and
higher than with D270: somebody could read the addresses of people who never chose this software. The advice to keep the admin behind a
VPN or an identity proxy does not cover the port for subscribers, which must be public.
