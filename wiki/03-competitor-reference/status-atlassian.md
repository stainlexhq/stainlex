---
title: Status pages, Atlassian Statuspage
sources:
  - https://www.atlassian.com/software/statuspage/pricing
  - https://www.atlassian.com/software/statuspage/features
  - https://support.atlassian.com/statuspage/resources/
  - https://support.atlassian.com/statuspage/docs/schedule-maintenance/
  - https://support.atlassian.com/statuspage/docs/display-historical-uptime-of-components/
  - https://support.atlassian.com/statuspage/docs/notification-event-triggers/
  - https://support.atlassian.com/statuspage/docs/set-up-role-based-access-control/
  - https://support.atlassian.com/statuspage/docs/create-and-manage-api-keys/
  - https://developer.statuspage.io/
  - https://metastatuspage.com/api
retrieved: 2026-12-28
---

# Status pages, Atlassian Statuspage

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records **Atlassian Statuspage**, the hosted status page product that a stainlex
status page would replace. It is competitor research ([P11, P12](../01-principles/principles.md)). The checks that
would feed such a page come from [F48, stainlex monitor](../02-spec/f48-stainlex-monitor.md).

All URLs retrieved 2026-12-28. Paraphrased, not quoted. The full record, with a source for every claim and a table of
174 numbered features (SP-1 onwards), is [raw 15](../99-method/raw/15-statuspage-atlassian-research.md).

## What it is

A hosted page that tells users whether a service works. The team posts incidents and planned maintenance; the page
shows them, and subscribers are told. **It does no monitoring.** Other tools tell it what is broken, by API, by email
or through an integration, and Atlassian advises against full automation
([know when to automate your status page](https://support.atlassian.com/statuspage/docs/know-when-to-automate-your-status-page/)).

## Page types and price

| Type | Who can view | Price a month |
|---|---|---|
| Public | Anyone | Free, $29, $99, $399, $1,499 |
| Private | Employees, by SAML or IP address | $79, $249, $599, $1,499 |
| Audience-specific | Named users, each seeing only their own components | From $300 |

What the money buys on public pages ([pricing page](https://www.atlassian.com/software/statuspage/pricing)):

| | Free | Hobby | Startup | Business | Enterprise |
|---|---|---|---|---|---|
| Subscribers | 100 | 250 | 1,000 | 5,000 | 25,000 |
| Team members | 2 | 5 | 10 | 25 | 50 |
| Metrics | 2 | 5 | 10 | 25 | 50 |
| Adds | 25 components | custom domain | SMS, webhooks, custom CSS, team SSO | custom HTML and JS, component subscriptions, roles | purchase orders |

- Enterprise adds almost no features over Business; it raises the limits. On private pages it also lists alerting
  integrations and an account representative.
- Paid pages can hold 1,100 components, and any page 100 open incidents.

## Components and uptime

- **Five statuses:** operational, under maintenance, degraded performance, partial outage, major outage. Groups are one
  level deep.
- **The overall status** is computed from the components by fixed rules and cannot be set by hand
  ([top level status and incident impact calculations](https://support.atlassian.com/statuspage/docs/top-level-status-and-incident-impact-calculations/)).
- **Uptime** counts major outage in full and partial outage at 30%. Degraded performance and maintenance never count.
  The weight cannot be changed. The page shows 90 days; `/uptime` shows the months before
  ([display historical uptime of components](https://support.atlassian.com/statuspage/docs/display-historical-uptime-of-components/)).
- **History can be edited** by hand, day by day, in the app only. No public marker of an edit is documented.
- **Third-party components** copy a vendor's status, with an override.

## Incidents

- Investigating → identified → monitoring → resolved, then an optional postmortem.
- **Impact** (none, minor, major, critical) is computed from the affected components, and can be overridden.
- Each update can notify subscribers or stay silent. Notifying needs at least one affected component.
- Templates, template groups, silent backfill, autosaved postmortem drafts.
- The team is reminded of an open incident after 3, 6, 12 and 24 hours by default; the hours can be changed.

## Scheduled maintenance

The part a replacement must get right ([schedule maintenance](https://support.atlassian.com/statuspage/docs/schedule-maintenance/)).

- **Lifecycle:** scheduled → in progress → verifying → completed. Completed is final. There is no cancelled status.
- **At creation:** notify now, or not.
- **60 minutes before:** one reminder by email and SMS. The team gets its own email three hours before.
- **At the start:** optionally move to in progress, set the components to under maintenance, and notify.
- **At the end:** optionally move to completed, set the components back to operational, and notify. This works only if
  the maintenance was already in progress or verifying.
- Each of these is a separate switch, in the app and in the API.

**Gaps users complain about:**

- The reminder time is fixed: no seven-day or one-day notice.
- No calendar view and no iCal feed.
- No recurring maintenance is documented.
- No way to announce work whose time is not known yet.

## Subscribers

| Channel | Lowest public plan | Notes |
|---|---|---|
| Email | Free | A link must be clicked; this cannot be skipped since February 2024 |
| Slack | Free | Public pages only |
| Microsoft Teams | Free | Public pages only; needs a Workflows URL |
| SMS | Startup | Eleven countries in full |
| Webhook | Startup | Must answer 2xx within 30 seconds; no signature documented |
| RSS, Atom | not stated | Not on audience-specific pages |

- **Scope:** the whole page, chosen components (Business and up), or one incident.
- **SMS is sent less:** only when something is created, starts or ends ([notification event triggers](https://support.atlassian.com/statuspage/docs/notification-event-triggers/)).
- **Quarantine:** an address that fails for good gets nothing more and is deleted after 90 days. A webhook gets 10
  tries over about an hour ([view quarantined subscribers](https://support.atlassian.com/statuspage/docs/view-quarantined-subscribers/)).
- **CSV import and export** for email, SMS and webhook. Slack has neither.
- **Own From address**, with SPF, DKIM and an ownership record.

## Automation and metrics

- **Email automation:** a mail with UP or DOWN in its subject sets a component. It is ignored while an incident or
  maintenance is open ([get started with email automation](https://support.atlassian.com/statuspage/docs/get-started-with-email-automation/)).
- **Integrations:** PagerDuty (the richest: rules, templates, merging), Opsgenie (shuts down 2027-12-15), VictorOps,
  xMatters, Pingdom, New Relic, Pingometer, Jira, Jira Service Management, Zendesk, Slack, Teams.
- **System metrics:** charts from Pingdom, New Relic, Datadog or the customer's own data. One point per 30 seconds,
  with 28 days of back-fill.

## Access

- **Team:** Atlassian accounts. Page permissions on every plan; three roles per page (incidents, maintenances,
  configuration) from Business. SSO needs an Atlassian Guard subscription.
- **Viewers:** SAML on private pages, IP allowlist from Growth, passwords or SAML on audience-specific pages.
- **Activity log** on every plan, with no export and no API.

## Look and embedding

- Logo, favicon and twelve colours on every plan; CSS from Startup; HTML and JavaScript from Business. A custom domain
  is required for all three kinds of code on public pages.
- TLS is free and automatic. Customers cannot bring their own certificate.
- No built-in translation: it needs a paid Localize account.
- "Powered by" has no off switch.
- The status embed shows a flag on the customer's own site, only while something is wrong or planned.

## APIs

- **Public, `/api/v2/*.json`,** on every page: `summary`, `status`, `components`, `incidents`, `incidents/unresolved`,
  `scheduled-maintenances`, and its `upcoming` and `active` lists. No key and no rate limit on public pages. Many tools
  read these, so the exact shapes are in [raw 15 §9](../99-method/raw/15-statuspage-atlassian-research.md). The
  documented examples are older than what is served.
- **Manage API,** `https://api.statuspage.io/v1`: 112 operations at 60 requests a minute. Keys have full access and
  expire within a year. There is no read-only key.

## Hosting and licence

Closed source and hosted only. The page depends on Atlassian's platform. In February 2026 system metrics were off for
three weeks ([incident](https://metastatuspage.com/incidents/5qz1439fhrtp)), and a key clean-up broke API access for
nearly eight hours ([incident](https://metastatuspage.com/incidents/ctw5xv6t643h)).

Atlassian now also offers status pages inside Jira Service Management, on its Enterprise plan only
([staff post](https://community.atlassian.com/forums/discussion/3192703/no-more-incident-communication-stress-introducing-status-pages-and-ai-powered-updates-in-jsm)). No end date for Statuspage was found.

## Migrating away

| Comes out through the API | Does not come out |
|---|---|
| Page settings, components, groups | Custom CSS and HTML, SAML settings, integration rules |
| All incidents, updates, postmortems, maintenances | Status changes made outside an incident, except as uptime totals |
| Templates | Names of template groups |
| Email, SMS and webhook subscribers, with their components | Slack subscribers, who must subscribe again. Teams: UNCONFIRMED |
| Uptime totals per component and date range | Which days were edited by hand |
| Metric definitions | **Metric history.** No endpoint reads the points |
| Audience-specific users and groups | Their passwords; the activity log; page analytics |

- 25,000 subscribers take about four minutes at the rate limit.
- Export before cancelling: a cancelled page can go inactive at once ([cancel your subscription](https://support.atlassian.com/statuspage/docs/cancel-your-subscription/)).
- Subscribers are personal data. The export gives a created date, but no other proof of consent.

## What this means for stainlex

These are inputs to the plan, not decisions.

- **Serve the same `/api/v2` shapes,** so that tools reading a customer's page keep working after a move.
- **Price gates to remove under [P10](../01-principles/principles.md):** component subscriptions, roles, SSO, webhooks,
  custom code, viewer limits.
- **Places to be better:** several reminder times, a calendar feed, recurring maintenance, a cancelled status, signed
  webhooks, a read-only key, an exportable activity log, a visible note on edited uptime.
- **The gap stainlex already fills:** Statuspage has no checks of its own; stainlex monitor does.
- **Hard to match when self-hosted:** SMS and email delivery need the customer's own provider accounts.
