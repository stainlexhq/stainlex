---
id: F50
title: stainlex status page
status: specified
area: platform
phase: 4
depends_on: [F4, F42, F47, F48]
stainless_keys: []
---

# F50 — stainlex status page

**Area: platform · Phase 4 (D245, proposed) · Stainless parity: none (Stainless had no status page; replaces Atlassian
Statuspage)**

Stainlex is an open-source SDK generator with an API monitor ([F48](f48-stainlex-monitor.md)). This feature is a
**self-hosted status page**: a public page that says what works, what does not and what is planned, a small admin where
the team writes it, and a link to the monitor that prepares the text when something breaks. It replaces Atlassian
Statuspage ([what it does](../03-competitor-reference/status-atlassian.md)).

**The pitch.** Your status page as plain files on any store or CDN, so it stays up when you do not. Your monitor drafts
the incident; you press Publish. Every feature Atlassian sells up to its Enterprise plan is planned, with no paid tier.

**Four things are decided** by the user, 2026-12-28 ([D241 to D244](../06-decisions/decision-log-phase-4-f50-v1.md)):
Docker first and Cloudflare second; the monitor drafts and a person publishes, with an automatic switch per component;
four ways to sign in; release by release, core first. The rest is proposed there. Design: [part
1](../07-implementation/phase-4/f50-status-page-design-v1.md), [part
2](../07-implementation/phase-4/f50-status-page-design-2-v1.md),
[shapes](../07-implementation/phase-4/f50-status-page-design-appendix-v1.md).

## Must do: the core release

- **A public page of plain files.** No server and no database are needed to read it. It shows the overall status, the
  components in groups, 90 days of uptime, open incidents, planned downtime and recent history. It works without
  JavaScript, on a phone, by keyboard and with a screen reader.
- **It says how old it is.** If nothing has refreshed the page for ten minutes, the page itself tells the reader.
- **Add downtime in one screen.** Three things to fill in: what, which parts, when. Times are typed and shown in the
  viewer's own zone. Everything else has a default. Downtime can be extended, finished early or cancelled.
- **Incidents** from first report to resolved, with templates, silent backfill, an impact worked out from the
  components, and a postmortem.
- **The monitor link.** A failure that lasts prepares a draft and alerts the team with a link. One click publishes it. A
  component can be switched to publish by itself. A service that goes up and down makes one incident, not twenty.
- **Team sign-in:** Google (one company domain), GitHub (one organisation or team), Microsoft, Okta or any OpenID
  Connect provider, and an email link. Three roles: owner, editor, reader.
- **A second way in, and a second way to write.** The host's command line prints a sign-in link when the identity
  provider or email is down. The same commands publish straight to the public store when the admin itself is down, and
  the admin picks those updates up when it returns.
- **Email subscribers:** confirmed sign-up, the whole page or chosen components, one-click unsubscribe, import, export
  and deletion. Sending survives a restart.
- **Feeds and JSON as files:** RSS, Atom, a calendar of planned downtime, and Statuspage's `/api/v2` files in the same
  shapes, so tools that read the old page keep working.
- **An embed:** a small script and a badge for the team's own site.
- **An API and a CLI for agents.** The API has the shapes of Statuspage's Manage API, so a script moves by changing its
  address and key. Keys can be read-only. Every command is non-interactive and prints JSON.
- **Import from Statuspage** with a preview: settings, components, history, templates and subscribers ([the
  move](../04-migration/from-atlassian-statuspage-v1.md)).
- **A log of every change**, with who and when, that can be exported.
- **Look after itself.** Backups, schema upgrades, retries and retention need no person. One command says what is wrong.

**Later releases.** Every other Statuspage feature has a named release in the [coverage
table](../07-implementation/phase-4/f50-status-page-coverage-v1.md):

| Release | What it adds |
|---|---|
| **R2, Cloudflare and channels** | The same product on Cloudflare; SMS, webhook, Slack and Teams subscribers; single-incident subscriptions; bounce handling; a second provider; more reminder times; repeating downtime; MCP tools |
| **R3, integrations and metrics** | Alerts from PagerDuty, Opsgenie and others; email automation; third-party components; metric charts, from the monitor too; Jira, Zendesk, Intercom; posts to X |
| **R4, teams and look** | Several pages, finer roles, passkeys, custom CSS, HTML and JavaScript, languages, page analytics |
| **R5, private and audience pages** | Viewer sign-in, SAML, IP allowlist, viewer groups, each viewer's own page |

## The rules that shape it

1. **The page, the admin and the monitor can each fail alone.** Losing one never takes down another.
2. **Everything in the public store is public.** No address, name of a team member, draft or secret is ever written
   there. This holds by construction: files are built from a list of allowed fields.
3. **Nothing goes public by itself** unless a person switched that component to automatic.
4. **Late is worse than wrong for reminders, and lost is worse than twice for incidents.** A reminder that is out of
   date is dropped. After a crash a few people may get the same incident email twice; nobody is silently skipped.
5. **The team's own accounts only.** Its store, its mail provider, its identity provider. Stainlex sees nothing (P8).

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
- Our own code: [code survey](../07-implementation/phase-4/status-page-code-survey-v1.md).

## Acceptance

Core release. Each line is a test that runs in CI unless it says otherwise.

1. With the admin and the monitor both stopped, every public page, feed and JSON file still loads from the store.
2. Ten minutes after the admin stops, an open page tells the reader that it may be out of date.
3. On a 390-pixel-wide screen, a signed-in person schedules downtime by filling in a title, one component and a start
   time, and pressing one button. The page shows it within 90 seconds.
4. A maintenance crosses a daylight-saving change: its start, its end and its reminder are right in the page's zone, in
   the viewer's zone and in the calendar file.
5. With a one-minute check, a service that starts failing has a draft and a team alert within five minutes. Nothing
   public has changed. One click publishes it with the true start time.
6. A check that fails and recovers every three minutes for two hours makes one draft or one incident.
7. With a component on automatic, the same failure publishes, then resolves by itself. Once a person adds an update, the
   automation changes nothing more on that incident.
8. A check that cannot run, and a monitor that has stopped, never open an incident and never count as downtime.
9. With the admin container killed, `stainlex status incident open --without-admin` puts the incident on the page. When
   the container starts again, the incident is in the admin, once, and stays on the page.
10. With the identity provider and email both unreachable, `stainlex status sign-in-link` lets an owner in.
11. A publish is stopped after every single file write, in turn. Each time, the next pass ends with the same files as a
    publish that was never stopped.
12. 10,000 test subscribers are sent one update at 10 a second. The process is killed halfway and restarted. Everyone
    gets it, and at most 5 people get it twice.
13. A second update made while the first is still sending reaches people once, with the newest text.
14. An unsubscribe by one POST, with no cookie and no redirect, works. The person is not brought back by a later import.
15. No subscriber address or team member name appears in any published file or log line of the whole test run.
16. The `/api/v2` files have every key that Statuspage's live files have, with the same types.
17. Every admin route refuses a request with no session, a wrong role, or another site's origin. A route with no
    declared role fails the build.
18. Text holding scripts, event handlers and unsafe links is shown as text, on the page, in the admin, in feeds and in
    email.
19. An import from a recorded Statuspage account previews, imports, stops halfway, continues, and run again changes
    nothing.
20. A backup is restored on an empty host. Incidents published after the backup come back from the public files.
21. The public page passes an automated WCAG 2.2 AA check, and a person has used it by keyboard and screen reader.
22. A page of 1,100 components and 25,000 subscribers stays inside the budgets in the design's load section.
23. **Before the first release a person, not an agent, has reviewed the admin's security** and signed the review.

---

**Depends on:** [F4](f04-diagnostics.md), [F42](f42-stainlex-cli.md), [F47](f47-stainlex-mcp.md),
[F48](f48-stainlex-monitor.md) **Applies:** [P1, P3, P6, P8, P10, P11, P12](../01-principles/principles.md) ·
**Catalogue:** [all features](index.md)
