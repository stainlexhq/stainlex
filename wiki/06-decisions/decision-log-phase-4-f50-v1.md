---
title: Decision log — phase 4, F50 (status page)
count: 20
date: 2026-12-28
---

# Decision log — phase 4, F50

The decisions for F50, the **stainlex status page** ([F50](../02-spec/f50-status-page.md)): a self-hosted replacement
for Atlassian Statuspage in stainlex, an open-source SDK generator with an API monitor. The design is [part
1](../07-implementation/phase-4/f50-status-page-design-v1.md) and [part
2](../07-implementation/phase-4/f50-status-page-design-2-v1.md).

**D241 to D244 were ruled by the user on 2026-12-28 and are not open.** D245 to D260 are proposed by the design and wait
for review. D240 is not part of this log: it belongs to a fix that ships in 0.4.3.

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
gives one code path. (c) is a second thing to run at 3 a.m. (d) cannot hold subscribers safely or send a queue.
`node:sqlite` is a "release candidate" and not yet "stable"; it needs Node 24.15. **Cost if wrong.** Low: one adapter,
with (b) behind the same port.

### D247 — The public store holds only public things; publishing repairs itself

One bucket, all of it safe to read. Each file is replaced whole, details before the front page, and a last conditional
write names what is live. A pass that is stopped or meets another writer is run again.

**Options.** (a) this; (b) a new folder per publish and a pointer; (c) a private bucket beside the public one.
**Proposed: (a).** (b) is atomic across files but needs a rule or server in the reading path. (c) adds a second thing to
set up wrongly. **Departs** from "atomic" in the brief: atomic per file. **Cost if wrong.** Medium: (b) can be added in
the publisher without touching the pages.

### D248 — Writing without the admin is the same command with `--without-admin`

The CLI writes a create-only file to the public store, then draws and publishes the page. The admin takes the file in,
once, when it returns. It never emails by itself afterwards.

**Options.** (a) this; (b) a separate emergency tool; (c) edit the bucket by hand; (d) a second admin. **Proposed:
(a).** Amazon's backup tool of 2020 was slow because people did not know it. **Cost if wrong.** Low.

### D249 — The admin reads the monitor's store; components name their checks in the admin

**Options.** (a) read a small feed file once a minute; (b) signed webhooks from the monitor; (c) one process for both.
And for the mapping: in the admin, or in `monitors/config.yml`. **Proposed: (a), in the admin.** A lost webhook leaves
an incident open for ever. A mistake in `config.yml` would silence the team's alerts. **Needs** the monitor changes of
M22. **Cost if wrong.** Medium: (b) can join as a faster second way.

### D250 — Failures are confirmed by time, and a component has one open incident at most

Two failing runs at least 2 minutes apart confirm; two passing runs at least 5 minutes apart clear; a failure within 30
minutes reopens. After a person's update the automation keeps its hands off. Three automatic incidents a day on one
component, then drafts. Emailing subscribers from an automatic incident is a second switch, off by default.

**Options.** Counts of runs; time; only what the monitor says. **Proposed: time,** since runs slow down in an outage.
**Cost if wrong.** Low: two numbers per component.

### D251 — Incidents claim a status; uptime follows the public status with Statuspage's formula

A component shows the worst status that any open incident, maintenance or person claims for it. A published draft counts
from the first failure.

**Options.** (a) this; (b) the last update sets the status, as we read Statuspage; (c) uptime straight from the checks.
**Proposed: (a).** (b) turns a component green while another incident still holds it. (c) would show the public an
outage that nobody has published, against D242. **Cost if wrong.** Medium: figures would have to be worked out again.

### D252 — One API, in the shapes of Statuspage's

**Options.** (a) Statuspage's Manage API shapes, with additions; (b) our own; (c) both. **Proposed: (a).** Scripts and
agents move by changing an address and a key. (c) doubles the work and the attack surface. The price is their snake_case
and some odd shapes. **Cost if wrong.** Medium: (b) could be added later, never removed.

### D253 — The first owner and the emergency sign-in are the same host command

`status sign-in-link` prints a one-time link and needs only the database file.

**Options.** (a) this; (b) an owner's address in the configuration; (c) the first visitor; (d) a password form that a
variable switches on. **Proposed: (a).** (b) still needs a provider or mail to work. (c) is a race. (d) keeps a password
nobody uses. A new person starts as a reader. **Cost if wrong.** Low.

### D254 — No web framework and no UI framework

Handlers take a web `Request` and return a `Response`; screens are server-drawn HTML. One new dependency:
`openid-client`.

**Options.** (a) this; (b) Hono; (c) Vue or React for the admin; (d) Better Auth for sign-in. **Proposed: (a).** Fifteen
screens of forms. (b) is reasonable and small, and is the way out if our own routing grows. (d) has 49 published
advisories. **Cost if wrong.** Low for (b), high for (c), which is why it is not first.

### D255 — Two ports: the admin, and the subscriber links

**Options.** One port; two ports in one process; two processes. **Proposed: two ports, one process.** The admin can sit
behind a VPN while mail programs still reach the leave link. **Cost if wrong.** Low.

### D256 — Email is a queue in the same database, sent by SMTP

A person who has not yet got the first update gets only the second. After a crash up to five people may get one message
twice, and nobody is skipped. A provider's refusal stops the whole queue and tells the team.

**Options.** (a) this; (b) a queue server; (c) the provider's own list feature. **Proposed: (a).** 10,000 people at 10 a
second take 17 minutes. (b) is another service. (c) ties us to one vendor and gives it the list. **Cost if wrong.**
Medium.

### D257 — Private and audience pages come from a small gate; SAML is separate, optional and last

**Options for the page.** (a) a stateless gate that filters the page model before drawing; (b) the admin serves them;
(c) one set of secret files per group. **Proposed: (a).** (b) puts readers on the admin. (c) leaks with one link.
**Options for SAML.** Build it with `node-saml` in a package of its own; only document a bridge; leave it out.
**Proposed: build it in R5,** as the user wants the enterprise features, with a security review of its own. **Cost if
wrong.** High for security, which is why it is last and off by default.

### D258 — The order after the core: R2 Cloudflare and channels, R3 integrations and metrics, R4 teams and look, R5 private pages

**Options.** This order; private pages earlier; channels before Cloudflare. **Proposed: this.** Each release stands
alone. R2 serves the most teams that cannot yet move. R5 carries the most risk. **Cost if wrong.** Low: no release needs
the one before it.

### D259 — Confirmed subscribers are imported without asking them again

Unconfirmed ones are left behind; people who left are remembered as a hash. People added before 2024-02-29 may never
have confirmed, so the team chooses.

**Options.** Ask everyone; ask nobody; this. **Proposed: this.** The company stays the one responsible; only its
supplier changes. Asking everyone loses most of the list. **Cost if wrong.** Medium, and legal: the guide tells teams to
take their own advice.

### D260 — A named person reviews the admin's security before the core ships

**Options.** Agents' reviews only; a person on the team; an outside reviewer. **Proposed: a person, outside if
possible,** with design §15 as the list. It is the first code here with accounts and personal data, and the closest
projects have dozens of advisories. The same again before R4's custom code and R5. **Cost if wrong.** High.
