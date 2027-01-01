---
id: F50
title: stainlex status page
status: in-progress
area: platform
phase: 4
depends_on: [F4, F42, F47, F48]
stainless_keys: []
---

# F50 — stainlex status page

**Area: platform · Phase 4 (D245) · Stainless parity: none (Stainless had no status page; replaces Atlassian
Statuspage)**

Stainlex is an open-source SDK generator with an API monitor ([F48](f48-stainlex-monitor.md)). This feature is a
**self-hosted status page**: a public page that says what works, what does not and what is planned, a small admin where
the team writes it, and a link to the monitor that prepares the text when something breaks. It replaces Atlassian
Statuspage ([what it does](../03-competitor-reference/status-atlassian.md)).

**The pitch.** Your status page as plain files on any store or CDN, so it stays up when you do not. Your monitor drafts
the incident; you press Publish. Every feature Atlassian sells up to its Enterprise plan is planned, with no paid tier.

**Four things are decided** by the user, 2026-12-28 ([D241 to D244](../06-decisions/decision-log-phase-4-f50-v1.md)):
Docker first and Cloudflare second; the monitor drafts and a person publishes, with an automatic switch per component;
four ways to sign in; release by release, core first. The user approved the rest on 2026-12-29. Design: [part
1](../07-implementation/phase-4/f50-status-page-design-v1.md), [part
2](../07-implementation/phase-4/f50-status-page-design-2-v1.md), [part
3](../07-implementation/phase-4/f50-status-page-design-3-v1.md),
[shapes](../07-implementation/phase-4/f50-status-page-design-appendix-v1.md).

## Must do

The user's core list ships in two steps. **Preview** is a team's page without email. **Core** adds email and the move
from Statuspage.

### Preview

- **Five steps from nothing to a live page,** and none of them is editing a file ([the
  list](../07-implementation/phase-4/f50-status-page-design-v1.md)).
- **A public page of plain files.** No server and no database are needed to read it. It shows the overall status, the
  components in groups, 90 days of uptime, open incidents, planned downtime and recent history. It works without
  JavaScript, on a phone, by keyboard and with a screen reader.
- **It never shows old news as new.** An open page catches up by itself, and tells the reader when it cannot.
- **Add downtime in one screen.** Three things to fill in: what, which parts, when. Times are typed and shown in the
  viewer's own zone. Everything else has a default. Downtime can be extended, finished early or cancelled.
- **Incidents** from first report to resolved, with silent backfill and an impact worked out from the components.
- **The monitor link.** A failure that lasts, or that keeps coming back, prepares a draft and alerts the team with a
  link. One click publishes it. A component can be switched to publish by itself. A service that goes up and down makes
  one incident, not twenty.
- **Team sign-in:** Google (one company domain), GitHub (one organisation or team), Microsoft, Okta or any OpenID
  Connect provider, and an email link. Three roles: owner, editor, viewer.
- **A second way in, and a second way to write.** The host's command line prints a sign-in link when the identity
  provider or email is down. The same commands publish straight to the public store when the admin itself is down, from
  several laptops at once if need be, and the admin takes those updates in before it does anything by itself.
- **Feeds and JSON as files:** RSS, Atom, and Statuspage's `/api/v2` files in the same shapes, so tools that read the
  old page keep working.
- **An API and a CLI for agents,** in the shapes of Statuspage's Manage API, for components, incidents and maintenances.
  Keys can be read-only. Every command is non-interactive and prints JSON.
- **Professional by default, yours when you want.** The page wears the approved stainlex look. Name, logo and accent are
  settings; your own CSS, and your own HTML header and footer, change everything else.
- **A log of every change,** with who and when.
- **Looks after itself.** Backups, schema upgrades, retries and retention need no person. One command says what is
  wrong.

### Core

- **Email subscribers:** confirmed sign-up, the whole page or chosen components, one-click unsubscribe, import, export
  and deletion. Sending survives a restart, and goes on when the page's store is down.
- **Import from Statuspage** with a preview: settings, components, history, postmortems, templates and subscribers ([the
  move](../04-migration/from-atlassian-statuspage-v1.md)). It can be run again safely.
- **Templates and postmortems,** the page's colours, and the API for subscribers.
- **A status hub:** paste the addresses of other status pages, and the page shows each one's live state. A page with nothing
  else is a hub for a company with many products; on a normal page the same list shows the suppliers. A page that does not
  answer is never shown as working. [Design](../07-implementation/phase-4/f50-status-page-design-hub-v1.md).

### Later releases

Every other Statuspage feature has a named release in the [coverage
table](../07-implementation/phase-4/f50-status-page-coverage-v1.md):

| Release | What it adds |
|---|---|
| **R2, Cloudflare, channels and comforts** | The same product on Cloudflare; SMS, webhook, Slack and Teams subscribers; single-incident subscriptions; bounce handling; a second provider; the embed and badge; a calendar file; uptime corrections; template folders and ready-made texts; the rest of the API; more reminder times; repeating downtime; MCP tools |
| **R3, integrations and metrics** | Alerts from PagerDuty, Opsgenie and others; email automation; third-party components; metric charts, from the monitor too; Jira, Zendesk, Intercom; posts to X |
| **R4, teams and look** | Several pages, finer roles, passkeys, custom JavaScript, languages, page analytics |
| **R5, private and audience pages** | Viewer sign-in, SAML, IP allowlist, viewer groups, each viewer's own page |

## The rules that shape it

1. **The page, the admin and the monitor can each fail alone.** Losing one never takes down another.
2. **Everything in the public store is public.** No address, name of a team member, draft or secret is ever written
   there. This holds by construction: files are built from a list of allowed fields.
3. **Nothing goes public by itself** unless a person switched that component to automatic.
4. **Late is worse than wrong for reminders, and lost is worse than twice for incidents.** A reminder that is out of
   date is dropped. After a crash a few people may get the same incident email twice; nobody is silently skipped.
5. **What the clock or the monitor starts waits until the admin has read what was written without it.** What a person
   does never waits.
6. **A broken part is off and says so.** It never stops another part, and nothing stops the emergency command but the
   store.
7. **The team's own accounts only.** Its store, its mail provider, its identity provider. Stainlex sees nothing (P8).

## What it does not do

- No hosted service, no telemetry, no paid tier. Sign-in is to the team's own server, not an account with stainlex.
- No on-call schedules, escalation or incident rooms. The monitor's PagerDuty channel wakes people; this page informs
  them.
- No checks of its own. That is F48.
- No plugin system, no queue server, no second database, no UI framework.
- No automatic failover between two copies of the page. One command publishes to another store, and the runbook says
  when.
- It does not write incident text with a language model.
- It does not certify that a team meets a law. It gives the tools: consent record, export, deletion, retention.

## Evidence

- Statuspage: [raw 15](../99-method/raw/15-statuspage-atlassian-research.md), 174 numbered features.
- Others: [raw 16](../99-method/raw/16-status-page-market-research.md) and [the readable
  page](../03-competitor-reference/status-others.md).
- Hubs: [raw 17](../99-method/raw/17-status-hubs-research.md).
- Our own code: [code survey](../07-implementation/phase-4/status-page-code-survey-v1.md).

## Acceptance

Each line is a test that runs in CI unless it says otherwise.

**Preview**

1. Someone who has never seen stainlex follows the five steps, with a store and a server given, and has a live page
   within 15 minutes. By a person, with a clock.
2. With the admin and the monitor both stopped, every public page, feed and JSON file still loads from the store.
3. Ten minutes after the admin stops, an open page tells the reader that it may be out of date. With a CDN that keeps
   the old page for 30 seconds after `live.json` has moved, an open page still ends on the new one.
4. On a 390-pixel-wide screen, a signed-in person schedules downtime by filling in a title, one component and a start
   time, and pressing one button. The page shows it within 90 seconds.
5. Downtime that crosses a daylight-saving change, starts at a time that does not exist, or at one that happens twice,
   has the right start and end in the page's zone and in the viewer's.
6. With a one-minute check, a service that starts failing has a draft and a team alert within five minutes. Nothing
   public has changed. One click publishes it with the true start time.
7. A check that fails every other run opens one draft. One that fails and recovers every three minutes for two hours
   makes one draft or one incident. One that fails during maintenance and goes on failing opens a draft five minutes
   after the maintenance ends.
8. With a component on automatic, the same failure publishes, then resolves by itself. Once a person adds an update, the
   automation changes nothing more on that incident. A feed that was quiet and returns with one good run resolves
   nothing.
9. A check that cannot run, and a monitor that has stopped, never open an incident and never count as downtime.
10. With the admin killed, `stainlex status incident open --without-admin` puts the incident on the page, with every
    secret but the store's unset. Two people do it at the same moment and both incidents are on the page. When the admin
    starts again, both are in it, once, at the same addresses.
11. Downtime cancelled with `--without-admin` ten minutes before its start does not start when the admin returns after
    it.
12. An emergency file that does not fit is shown as a conflict, and the files after it are taken in.
13. With the identity provider and email both unreachable, `stainlex status sign-in-link` lets an owner in. A known
    email arriving through a second provider makes no second person and gets no access.
14. A publish is stopped after every single write and delete, in turn. Each time, the next pass ends with the same files
    as a publish that was never stopped.
15. A deleted incident is gone from every public file after one pass.
16. A backup is restored on an empty host. Incidents published after it come back from the public files. An ordinary
    return after CLI writes does not start a restore.
17. The clean-up deletes one of every kind of old row, with all its neighbours present.
18. The `/api/v2` files have every key that Statuspage's live files have, with the same types.
19. Every admin route refuses a request with no session, a wrong role, or another site's origin. A route with no
    declared role fails the build.
20. Text holding scripts, event handlers and unsafe links is shown as text, on the page, in the admin, in feeds and,
    from Core, in email.
21. No draft, team member's name or note appears in any published file, `emergency/` included; from Core, no
    subscriber's address either, nor in any log line.
22. The public page passes an automated WCAG 2.2 AA check. *(Until 2026-12-30 also: a person has used it by keyboard and
    screen reader. Waived by the user, D270.)*
23. **A person, not an agent, has reviewed the admin's security** and signed the review. *(Until 2026-12-30 this came before
    the release. It now follows it, D270, and users are told that it is open.)*

*Note, 2026-12-30: the proof of lines 1 to 22 is on [the Preview proof](../07-implementation/phase-4/preview-proof-v1.md). Lines 1, 4, 7 and 9 are not fully proved there, and line 22 is the automated part only (D270). No outside person has reviewed the admin's security yet.*

**Core**

24. 10,000 test subscribers are sent one update at 10 a second. The process is killed halfway and restarted. Everyone
    gets it, and at most 5 people get it twice.
25. A second update made while the first is still sending reaches people once, with the newest text.
26. With the public store down, an update's email starts within two and a half minutes.
27. While 1,000 people a minute sign up, an incident post succeeds at the first try.
28. An unsubscribe by one POST, with no cookie and no redirect, works. Sending cannot be switched on until a test
    email's signature covers both unsubscribe headers.
29. An import from a recorded Statuspage account previews, imports, stops halfway and continues. Run again, it changes
    nothing, keeps an edit made here, and brings back nobody who left. An outage on the day of the import counts in that
    day's uptime.
30. A row of a plain CSV with no proof of consent is asked once, and gets nothing else until it says yes.
31. A page of 1,100 components and 25,000 subscribers stays inside the budgets in the design's load section.
32. **Before Core ships, a person has reviewed sign-up, the queue, the import and the hub's calls to other hosts,**
    and signed the review. *(Until 2026-12-31 this came before the release. It now follows it, D271, and users are told that
    it is open.)*

**Core, the status hub**

33. A person pastes twenty addresses and presses two buttons. Within two minutes the public page has every name, state and link.
34. With every mix of states, the headline says "all" and `/api/v2` says `none` only when every page was read and is well.
35. A page that stops answering keeps its state for five minutes and then has none, with the time. When the admin stops, an open hub takes
    every state away after ten minutes, and `--without-admin` publishes none.
36. No request reaches a private address: not by number, by name, by redirect, or when the DNS changes its answer between the check and the call.
37. An answer that is HTML, too large, too slow or of the wrong shape gives "No information". No text of another page is in any public file.
38. A page that lists itself is refused. Two hubs that list each other pass no state on.
39. The sign-up of a hub says that it brings news of the hub only, and a changed state of a product sends no mail.
40. The other pages of an imported account are offered as a list. Once the page exists, the list of a hub can be filled, changed and emptied by API and CLI alone (narrowed 2026-12-31: the page, its first key and the title of the list are made in the admin).

*Note, 2026-12-31: what holds each of the 40 lines is on [the Core proof](../07-implementation/phase-4/core-proof-v1.md). Tests prove 36
of them, 4, 7 and 9 among them, which the note above still calls open. Not proved are 1 (nobody has tried it with a clock), 23 and 32 (no
outside person has reviewed the security: D270, D271) and a part of 40: the page, its first API key and the title of the list need a screen of
the admin. The [second drill](../07-implementation/phase-4/core-drill-v1.md), with a real mail provider and a real Statuspage account, has not been held yet.*

---

**Depends on:** [F4](f04-diagnostics.md), [F42](f42-stainlex-cli.md), [F47](f47-stainlex-mcp.md),
[F48](f48-stainlex-monitor.md) **Applies:** [P1, P3, P6, P8, P10, P11, P12](../01-principles/principles.md) ·
**Catalogue:** [all features](index.md)
