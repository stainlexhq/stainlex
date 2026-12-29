---
title: Raw 15 — Atlassian Statuspage research (features, limits, API, export)
round: status-page
date: 2026-12-28
---

# Raw 15 — Atlassian Statuspage research (2026-12-28)

Research for a **stainlex status page**: a self-hosted, free replacement for Atlassian Statuspage, fed by stainlex
monitor. This page records what Statuspage does, up to its top plan. Every URL below was retrieved on **2026-12-28**.
Anything not checked against a primary source is marked **UNCONFIRMED**. Vendor documentation is paraphrased, never
copied. This page is immutable once committed; corrections go in a new raw file.

**What was read:**

- The Statuspage articles in the support site's sitemap (130 pages fetched; those about product features read in full,
  those about invoices and account migration only skimmed), and the pricing, features and page-type pages.
- The REST API reference, through the OpenAPI document embedded in [REST API reference](https://developer.statuspage.io/) (version 1.0.0, 54 paths, 112 operations).
- The public Status API documentation at [metastatuspage.com/api](https://metastatuspage.com/api), and the live JSON
  that page links to. Metastatuspage is Atlassian's own status page for Statuspage.
- Atlassian staff posts on the Community forum, and the public `STATUS` project on jira.atlassian.com.

**What does not exist:** no Statuspage changelog or release-notes page was found. Staff posts on the Community
article board are the nearest thing, so §1.4 is built from them.

**Plan names used below.** Public pages: Free, Hobby, Startup, Business, Enterprise. Private pages: Starter, Growth,
Corporate, Enterprise. Audience-specific pages ("ASP" below) have one base price that scales.

---

## 1. Page types, plans and prices

### 1.1 Page types

- **Public:** anyone can view it. **Private:** only authenticated users. **Audience-specific:** named users and groups,
  each seeing only their own components and metrics ([add a new status page](https://support.atlassian.com/statuspage/docs/add-a-new-status-page/), [what are audience specific pages](https://support.atlassian.com/statuspage/docs/what-are-audience-specific-pages/)).
- The page type can be switched freely only in trial. After activation, support must do it
  ([switch your trial page type](https://support.atlassian.com/statuspage/docs/switch-your-trial-page-type/)).
- One organisation can hold many pages, each billed on its own ([update your billing plan](https://support.atlassian.com/statuspage/docs/update-your-billing-plan/)). It can have at most two
  pages on the Free plan ([what do i get on a free plan](https://support.atlassian.com/statuspage/docs/what-do-i-get-on-a-free-plan/)).
- Audience-specific pages were once called "Access control" ([what are audience specific pages](https://support.atlassian.com/statuspage/docs/what-are-audience-specific-pages/)).

### 1.2 Prices and limits, as the pricing page has them

Source for all three tables: [pricing page](https://www.atlassian.com/software/statuspage/pricing). Prices are US dollars a month. The page shows no yearly price; yearly billing is
arranged by hand with support, against a signed order form.

**Public pages**

| | Free | Hobby | Startup | Business | Enterprise |
|---|---|---|---|---|---|
| Price | $0 | $29 | $99 | $399 | $1,499 |
| Subscribers | 100 | 250 | 1,000 | 5,000 | 25,000 |
| Team members | 2 | 5 | 10 | 25 | 50 |
| Metrics | 2 | 5 | 10 | 25 | 50 |
| Components | 25 | not stated | not stated | not stated | not stated |
| Email, Slack, Teams notifications | yes | yes | yes | yes | yes |
| SMS and webhook notifications | no | no | yes | yes | yes |
| Custom domain | no | yes | yes | yes | yes |
| Customisation | not listed | "Basic" | custom CSS | custom CSS, HTML, JS | custom CSS, HTML, JS |
| REST API | yes | yes | yes | yes | yes |
| Team SSO, with Atlassian Guard | no | no | yes | yes | yes |
| Component subscriptions | no | no | no | yes | yes |
| Role-based access control | no | no | no | yes | yes |
| Yearly purchase orders and invoices | no | no | no | no | yes |

**Private pages**

| | Starter | Growth | Corporate | Enterprise |
|---|---|---|---|---|
| Price | $79 | $249 | $599 | $1,499 |
| Employees (viewers) | 50 | 300 | 1,000 | 5,000 |
| Team members | 5 | 15 | 35 | 50 |
| Metrics | 5 | 15 | 35 | 50 |
| Notifications | email | email, SMS, webhook | email, SMS, webhook | email, SMS, webhook |
| Customisation | custom CSS | custom CSS, HTML, JS | custom CSS, HTML, JS | custom CSS, HTML, JS |
| Incident templates | yes | yes | yes | yes |
| Component subscriptions | no | yes | yes | yes |
| IP allowlisting | no | yes | yes | yes |
| Team SSO, with Atlassian Guard | yes | yes | yes | yes |
| Role-based access control | no | no | yes | yes |
| Yearly purchase orders and invoices | no | no | yes, "for eligible purchases" | yes |
| "Alerting integrations" listed | no | no | no | yes |
| Support | email | email | email | email, account representative |

**Audience-specific pages**

- From $300 a month: 25 team members, 10 groups, 500 users, 30 metrics; email, SMS and webhook notifications; custom
  CSS, HTML and JS; Manage API; team SSO; component subscriptions.
- The price rises per tier: tier 1 is $300; tiers 2–10 add $200 each; tiers 11–30 add $100 each; tiers 31 and up add
  $50 each ([audience specific page pricing](https://support.atlassian.com/statuspage/docs/audience-specific-page-pricing/)). What each extra tier adds to the user and group allowance is
  **UNCONFIRMED**: the article gives only tier 1's allowance.
- Role-based access control is also included ([set up role based access control](https://support.atlassian.com/statuspage/docs/set-up-role-based-access-control/)); the pricing page does not list it.

**In every plan**, says the public-page pricing FAQ ([pricing page](https://www.atlassian.com/software/statuspage/pricing)): incidents, components, scheduled maintenance, incident
templates, page analytics, component groups, basic customisation, REST API, third-party components, automation
integrations, chat integrations, status embed, activity log, Twitter integration, TLS, and unlimited notifications of
the kinds the plan allows.

### 1.3 Other limits

| Limit | Value | Source |
|---|---|---|
| Open incidents | 100 | [create an incident](https://support.atlassian.com/statuspage/docs/create-an-incident/) |
| Components per page | 1,100; the Free plan has 25 | [create a component](https://support.atlassian.com/statuspage/docs/create-a-component/), [pricing page](https://www.atlassian.com/software/statuspage/pricing) |
| Incident name | 255 characters | [REST API reference](https://developer.statuspage.io/) |
| Incident update body | 25,000 characters | [REST API reference](https://developer.statuspage.io/) |
| Impacts returned per incident | 500 | [REST API reference](https://developer.statuspage.io/) |
| Manage API | 60 requests a minute per key | [what are the different apis under statuspage](https://support.atlassian.com/statuspage/docs/what-are-the-different-apis-under-statuspage/), [REST API reference](https://developer.statuspage.io/) |
| Status API | not rate limited | [what are the different apis under statuspage](https://support.atlassian.com/statuspage/docs/what-are-the-different-apis-under-statuspage/) |
| Status embed traffic | limited above 50,000 requests a minute | [create and configure the recommended status embed](https://support.atlassian.com/statuspage/docs/create-and-configure-the-recommended-status-embed/) |
| SMS sign-ups | 10 per IP address per 4 hours | [enable subscribers](https://support.atlassian.com/statuspage/docs/enable-subscribers/) |
| Webhook response time | 30 seconds; only 2xx counts | [enable webhook notifications](https://support.atlassian.com/statuspage/docs/enable-webhook-notifications/) |
| Confirmation email link | expires after 90 days | [enable subscribers](https://support.atlassian.com/statuspage/docs/enable-subscribers/) |
| Quarantined subscriber | deleted after 90 days | [view quarantined subscribers](https://support.atlassian.com/statuspage/docs/view-quarantined-subscribers/) |
| Metric back-fill | 28 days | [what are system metrics](https://support.atlassian.com/statuspage/docs/what-are-system-metrics/) |
| Metric resolution | one point per 30 s; at least one every 5 minutes | [what are system metrics](https://support.atlassian.com/statuspage/docs/what-are-system-metrics/) |
| Audience user import | 20 MB CSV, one import at a time | [import users for audience specific pages](https://support.atlassian.com/statuspage/docs/import-users-for-audience-specific-pages/) |
| API list page size | 100, default and maximum | [REST API reference](https://developer.statuspage.io/) |
| Page deletion | 60-day wait, can be cancelled | [delete a page or organization](https://support.atlassian.com/statuspage/docs/delete-a-page-or-organization/) |

- **Trials.** Public: no time limit, but only the team can see the page; Business features; 25 subscribers; 10 team
  members; no SMS. Private: 30 days, Corporate features, 1,000 employees. ASP: 30 days, 500 users, 10 groups
  ([what do i get on a free trial](https://support.atlassian.com/statuspage/docs/what-do-i-get-on-a-free-trial/)).
- **Uptime commitment (SLA):** none was found on the pages read. UNCONFIRMED.

### 1.4 What changed recently

- **2023-02-28:** list endpoints page at 100 by default ([staff post](https://community.atlassian.com/forums/discussion/2089947/upcoming-changes-to-enforce-pagination-for-statuspages-authenticated-rest-api)).
- **2023-09-18:** custom reminder intervals for long-running incidents ([staff post](https://community.atlassian.com/forums/discussion/2478214/new-customizable-reminders-for-long-running-incidents-in-statuspage)).
- **2024-02-29:** email subscribers must always opt in; "skip confirmation" stopped working for email
  ([staff post](https://community.atlassian.com/forums/discussion/2624654/change-to-skip-confirmation-notification-option-in-statuspage)).
- **2024-03-01:** Microsoft Teams subscriptions, and incident creation from Jira Service Management
  ([staff post](https://community.atlassian.com/forums/discussion/2618566/announcing-new-statuspage-integrations)).
- **2024-03-11:** a one-time code is needed to manage an existing email subscription ([staff post](https://community.atlassian.com/forums/discussion/2634169/recent-subscriber-notification-changes-and-faqs)).
- **2025-01-31:** old Teams connector URLs stop; Teams now needs a Workflows URL ([staff post](https://community.atlassian.com/forums/discussion/2887436/update-to-setting-up-microsoft-teams-connection-to-statuspage)).
- **2026-01-31:** Librato metrics end ([add a librato metric](https://support.atlassian.com/statuspage/docs/add-a-librato-metric/)).
- **2026-06-30:** old API keys are deprecated, `api_key` in the query string ends, and new keys last at most 365 days
  ([create and manage api keys](https://support.atlassian.com/statuspage/docs/create-and-manage-api-keys/)). An earlier staff post gives 2026-05-15 ([staff post](https://community.atlassian.com/forums/discussion/3226055/upcoming-changes-to-statuspage-api-keys-action-required-by-may-15-2026)).
- **2027-12-15:** Opsgenie shuts down ([Atlassian](https://www.atlassian.com/software/opsgenie)), and with it one of
  the automation sources.
- **A second product exists.** From 2026-02-16 Jira Service Management's Enterprise plan has its own public status
  pages, with a limit of 10,000 subscribers a site ([staff post](https://community.atlassian.com/forums/discussion/3192703/no-more-incident-communication-stress-introducing-status-pages-and-ai-powered-updates-in-jsm)). Later posts add a Jira Automation action,
  staff-added email subscribers and guided custom domains, still Enterprise only
  ([staff post](https://community.atlassian.com/forums/Jira-Service-Management-articles/What-s-New-for-Status-Pages-in-JSM-Automation-Email-Subscribers/ba-p/3256218)).
  No end-of-life notice for Statuspage itself was found.

---

## 2. Components and uptime

### 2.1 Components and groups

- **Fields:** name, description, group, status, showcase (uptime shown), start date, position,
  `only_show_if_degraded` and `automation_email`. The API reference says the last two need "a special feature flag"
  ([REST API reference](https://developer.statuspage.io/)). Who gets the flag is UNCONFIRMED.
- **Five statuses:** `operational`, `under_maintenance`, `degraded_performance`, `partial_outage`, `major_outage`
  ([what is a component](https://support.atlassian.com/statuspage/docs/what-is-a-component/), [REST API reference](https://developer.statuspage.io/)).
- A status can be set through an incident, or directly on the Components page without one ([what is a component](https://support.atlassian.com/statuspage/docs/what-is-a-component/)).
  A direct change sends no email or SMS; it reaches webhook and Slack subscribers ([notification event triggers](https://support.atlassian.com/statuspage/docs/notification-event-triggers/)).
- **Groups:** one level. A component belongs to one group or none. Children are reordered by drag and drop
  ([create a component group](https://support.atlassian.com/statuspage/docs/create-a-component-group/)). A group cannot be empty: it needs component IDs to be created, and goes when its
  last child is deleted. Deleting a group leaves its children ungrouped ([REST API reference](https://developer.statuspage.io/)).
- **Third-party components:** pick a vendor from a list; its status is copied to the page automatically. Name and
  description can be edited, and the status overridden until the override is cleared. A company asks support to be
  listed ([add a third party component](https://support.atlassian.com/statuspage/docs/add-a-third-party-component/)). The size of the list is UNCONFIRMED.
- **New components and subscribers:** someone who never chose components gets new ones automatically; someone who chose
  does not ([enable component subscriptions](https://support.atlassian.com/statuspage/docs/enable-component-subscriptions/)).
- Deleting a component and making a new one loses its component subscribers
  ([display historical uptime of components](https://support.atlassian.com/statuspage/docs/display-historical-uptime-of-components/)).

### 2.2 The page's overall status

Rules, tested in this order ([top level status and incident impact calculations](https://support.atlassian.com/statuspage/docs/top-level-status-and-incident-impact-calculations/)):

| Components (two or more on the page) | Text shown |
|---|---|
| All operational | All Systems Operational |
| All major outage | Major System Outage |
| All partial outage | Partial System Outage |
| Any major outage | Partial System Outage |
| Any partial outage | Minor Service Outage |
| All degraded | Degraded System Service |
| Any degraded | Partially Degraded Service |
| Any under maintenance | System Under Maintenance |

- With one component the text follows it directly: Partially Degraded Service, Partial System Outage, Major System
  Outage, or Service Under Maintenance.
- With none it is always All Systems Operational, unless an incident is open.
- The same article writes both "Service Under Maintenance" and "System Under Maintenance". Which one is live for
  several components is UNCONFIRMED.
- The API's `status.indicator` is `none`, `minor`, `major` or `critical`
  ([Status API](https://metastatuspage.com/api)). What it returns under maintenance is UNCONFIRMED. The exact map
  from text to indicator is not documented; the examples give "Partial System Outage" as `major` and "Major System
  Outage" as `critical`.
- The overall status cannot be set by hand. A documented script changes only the words
  ([css and javascript snippets for customizations](https://support.atlassian.com/statuspage/docs/css-and-javascript-snippets-for-customizations/)).

### 2.3 Uptime showcase

All from [display historical uptime of components](https://support.atlassian.com/statuspage/docs/display-historical-uptime-of-components/) unless marked.

- Turned on per component. It adds 90 daily bars and a 90-day percentage to the page, and monthly history on `/uptime`.
- **Formula.** Downtime minutes = major outage minutes + 0.3 × partial outage minutes. The percentage is that downtime
  taken over the minutes in the period. The article prints the ratio without subtracting it from one.
- The 0.3 weight is fixed. Degraded performance and maintenance never count.
- **Driven by component states, not incidents.** An incident that sets no component to an outage changes nothing.
- **Colour of a day:** any downtime starts halfway between green and yellow; yellow at 20 minutes, orange at 40, red at
  60 and above. No data is grey. The colours are the page's own.
- **Start date** per component; days before it are not counted. It cannot move past recorded downtime.
- **Historical edits:** staff can change the hours and minutes of downtime for any day, and the change shows at once.
  The article calls the two editable values "major outage" and "degraded performance", which conflicts with its own
  formula (major and partial). A marker telling visitors that history was edited is not documented.
- **Groups:** a collapsed group shows an average of its uptime-enabled children.
- Hovering over a bar links to the incidents and maintenances of that day.
- The API returns `uptime_percentage`, `major_outage` and `partial_outage` in seconds, and related incidents, for at
  most six calendar months per call. The component must have the showcase on ([REST API reference](https://developer.statuspage.io/)). There is no API to edit history.
- The 90-day window is fixed; people ask for others ([comments](https://community.atlassian.com/forums/discussion/961136/edit-your-historical-uptime-data-for-a-more-accurate-uptime-showcase)).
- Which plan it needs is not stated. UNCONFIRMED; no gate was seen.

---

## 3. Incidents

### 3.1 Lifecycle

- **Statuses:** investigating, identified, monitoring, resolved ([create an incident](https://support.atlassian.com/statuspage/docs/create-an-incident/)). In the public JSON an
  incident with a published postmortem has the status `postmortem` ([Status API](https://metastatuspage.com/api)).
- **An incident has** a name, status, message, affected components with a new status each, a "send notifications"
  choice and a tweet choice ([create an incident](https://support.atlassian.com/statuspage/docs/create-an-incident/)).
- **API-only field:** `metadata`, a free JSON object whose top-level values must be objects ([REST API reference](https://developer.statuspage.io/)).
- **Updates** are added over time. Each keeps its status, body, time, affected components (old and new status) and
  whether it was notified ([live JSON](https://metastatuspage.com/api/v2/incidents.json)). A past update's body, displayed time, notification flag and tweet flag can be
  edited ([REST API reference](https://developer.statuspage.io/)).
- **Deleting** an incident is possible in the app and the API ([launch your status page](https://support.atlassian.com/statuspage/docs/launch-your-status-page/), [REST API reference](https://developer.statuspage.io/)).
- **Message format:** a fixed set of HTML tags: `a`, `b`, `big`, `em`, `i`, `small`, `tt`, `br`, `h1`–`h6`, `hr`, `img`
  ([add html tags in incident messages](https://support.atlassian.com/statuspage/docs/add-html-tags-in-incident-messages/)).
- Every incident has a page of its own and a short link ([live JSON](https://metastatuspage.com/api/v2/incidents.json)).

### 3.2 Impact and its override

- Values: none (black), minor (yellow), major (orange), critical (red), maintenance (black)
  ([top level status and incident impact calculations](https://support.atlassian.com/statuspage/docs/top-level-status-and-incident-impact-calculations/)).
- Computed from the incident's **affected components only**: all operational → none; all major outage → critical; all
  partial → major; any major → major; any partial → minor; any degraded → minor; any under maintenance → maintenance.
- Recomputed after each component change. Staff can override it from a menu, or with `impact_override` ([REST API reference](https://developer.statuspage.io/)).

### 3.3 Templates

- A template has a name, title, body, status to move to, affected components, group, "send notifications" and "tweet"
  defaults ([REST API reference](https://developer.statuspage.io/)). It works for incidents and maintenance. Templates can be grouped ([create a template group](https://support.atlassian.com/statuspage/docs/create-a-template-group/)).
- Atlassian publishes sample wording to copy ([incident template library](https://support.atlassian.com/statuspage/docs/incident-template-library/)).
- Templates can hold mustache tags filled from a PagerDuty webhook ([pagerduty mustache tags](https://support.atlassian.com/statuspage/docs/pagerduty-mustache-tags/)).

### 3.4 Backfill, postmortems, reminders

- **Backfill:** a past incident with a name, description and date. It never notifies anyone
  ([backfill an incident](https://support.atlassian.com/statuspage/docs/backfill-an-incident/)). Through the API a backfilled incident cannot name components ([REST API reference](https://developer.statuspage.io/)).
- **Postmortems:** only after an incident is resolved; written in a Markdown editor (part of GitHub's dialect); drafts
  are saved automatically ([create a postmortem](https://support.atlassian.com/statuspage/docs/create-a-postmortem/)). Publishing can notify subscribers and post a tweet; a published
  postmortem can be reverted or deleted ([REST API reference](https://developer.statuspage.io/)). Email, webhook and Slack get it; SMS does not
  ([notification event triggers](https://support.atlassian.com/statuspage/docs/notification-event-triggers/)).
- **Reminders to the team about an open incident** (`reminder_intervals`, [REST API reference](https://developer.statuspage.io/)):
  - default: after 3, 6, 12 and 24 hours;
  - after a list of rising hours, each from 1 to 24;
  - every N hours, N from 1 to 24;
  - off.
  They do not apply to scheduled maintenance. Nothing reminds after 24 hours, which users asked for
  ([comments](https://community.atlassian.com/forums/discussion/2478214/new-customizable-reminders-for-long-running-incidents-in-statuspage)).
- **Reminders about a forgotten component:** email after 3, 6, 12 and 24 hours when it is not operational
  ([update personal information and notifications](https://support.atlassian.com/statuspage/docs/update-personal-information-and-notifications/)).

### 3.5 The "send notifications" choice

- Chosen on every incident update, and it overrides everything else ([notification event triggers](https://support.atlassian.com/statuspage/docs/notification-event-triggers/)).
- It needs at least one affected component; without one it cannot be ticked ([create an incident](https://support.atlassian.com/statuspage/docs/create-an-incident/)).
- The incident screen shows a bell per update: sent, not sent, or disabled ([staff post](https://community.atlassian.com/forums/discussion/2634169/recent-subscriber-notification-changes-and-faqs)).

---

## 4. Scheduled maintenance

Main source: [schedule maintenance](https://support.atlassian.com/statuspage/docs/schedule-maintenance/). API field names are from [REST API reference](https://developer.statuspage.io/).

### 4.1 What a maintenance is

- The same record as an incident, with `scheduled_for` and `scheduled_until`. It is set with a start and a duration in
  hours and minutes, and can last days.
- It is shown on the page before it starts, and listed with past incidents after it ends.
- **Statuses:** scheduled → in progress → verifying → completed. Once completed it cannot be reopened.
- **Impact** is `maintenance` in the live data ([maintenance JSON](https://metastatuspage.com/api/v2/scheduled-maintenances.json)), and can be overridden.

### 4.2 The automation options

| Moment | Option | API field | Notes |
|---|---|---|---|
| Creation | Notify subscribers now | `deliver_notifications` | |
| Creation | Tweet | `auto_tweet_on_creation` | needs a linked account |
| 60 minutes before | Remind subscribers | `scheduled_remind_prior` | email and SMS; the time is fixed |
| 60 minutes before | Tweet | `auto_tweet_one_hour_before` | |
| Start time | Set status to in progress | `scheduled_auto_in_progress` | `scheduled_auto_transition` is an alias |
| Start time | Set affected components to under maintenance | `auto_transition_to_maintenance_state` | |
| Start time | Notify | `auto_transition_deliver_notifications_at_start` | email, SMS, webhook |
| Start time | Tweet | `auto_tweet_at_beginning` | |
| End time | Set status to completed | `scheduled_auto_completed` | only if it is in progress or verifying |
| End time | Set affected components to operational | `auto_transition_to_operational_state` | |
| End time | Notify | `auto_transition_deliver_notifications_at_end` | email, SMS, webhook |
| End time | Tweet | `auto_tweet_on_completion` | |

Facts that shape a replacement:

- **The end option depends on the start option.** A maintenance still in `scheduled` at its end time is not completed.
- **The reminder is written into the record.** On Atlassian's own page it is a second update with the status
  `scheduled` and a line saying the work begins in 60 minutes ([maintenance JSON](https://metastatuspage.com/api/v2/scheduled-maintenances.json)).
- **The team** gets its own email three hours before the start ([update personal information and notifications](https://support.atlassian.com/statuspage/docs/update-personal-information-and-notifications/)).
- **`monitoring_at`** holds the time a maintenance entered `verifying` ([maintenance JSON](https://metastatuspage.com/api/v2/scheduled-maintenances.json)).
- **Notifications by channel:** created, in progress and completed go to email, SMS, webhook and Slack; other updates
  skip SMS ([notification event triggers](https://support.atlassian.com/statuspage/docs/notification-event-triggers/)). Whether webhook and Slack get the 60-minute reminder is UNCONFIRMED: the
  article names only email and SMS.
- **Uptime:** maintenance never counts as downtime ([display historical uptime of components](https://support.atlassian.com/statuspage/docs/display-historical-uptime-of-components/)).
- **Email automation** is ignored while a maintenance is open on the page (§6.1), and the PagerDuty integration can
  ignore alerts during one ([set up a pagerduty integration](https://support.atlassian.com/statuspage/docs/set-up-a-pagerduty-integration/)).
- **The status embed** shows a maintenance from 24 hours before it starts ([what is status embed](https://support.atlassian.com/statuspage/docs/what-is-status-embed/)).
- **The API** lists scheduled, upcoming and active maintenances separately ([REST API reference](https://developer.statuspage.io/)).
- **Permission:** "Manage maintenances" is a role of its own ([set up role based access control](https://support.atlassian.com/statuspage/docs/set-up-role-based-access-control/)).

### 4.3 What it does not do

- **Only one reminder, 60 minutes before.** Staff confirmed that seven-day and one-day reminders are not possible, with
  a request open
  ([thread](https://community.atlassian.com/forums/Statuspage-questions/customising-reminders/qaq-p/1751749)).
- **No calendar view** of maintenance
  ([thread](https://community.atlassian.com/forums/Statuspage-questions/Calendar-view-on-statuspage/qaq-p/1425995)).
- **No notice without a fixed time.** Staff suggest a wide window instead; the request is `STATUS-877`
  ([thread](https://community.atlassian.com/forums/Statuspage-questions/Notifying-users-of-coming-changes/qaq-p/3243676)).
- **No recurring maintenance** is documented, and the API has no field for it.
- **No cancelled status.** The four statuses above are the only ones. How a cancelled maintenance should be recorded
  is not documented.
- **No link from a Jira change request to a maintenance**; users asked for it ([comments](https://community.atlassian.com/forums/discussion/2618566/announcing-new-statuspage-integrations)).

---

## 5. Subscribers and notifications

### 5.1 Channels

| Channel | Page types | Lowest plan | Counted as a subscriber |
|---|---|---|---|
| Email | all | Free / Starter / ASP | yes, one per address |
| SMS | all | Startup / Growth / ASP | yes, one per number |
| Webhook | all | Startup / Growth / ASP | yes, one per webhook |
| Slack | public only | Free | yes, one per channel |
| Microsoft Teams | public only | Free | not stated |
| RSS and Atom | not ASP | not stated | no |

Sources: [pricing page](https://www.atlassian.com/software/statuspage/pricing), [how are subscribers counted](https://support.atlassian.com/statuspage/docs/how-are-subscribers-counted/), [enable slack subscriptions](https://support.atlassian.com/statuspage/docs/enable-slack-subscriptions/), [staff post](https://community.atlassian.com/forums/discussion/2618566/announcing-new-statuspage-integrations), [REST API reference](https://developer.statuspage.io/).

- **Only active subscribers count** against a paid plan. In a trial all do ([how are subscribers counted](https://support.atlassian.com/statuspage/docs/how-are-subscribers-counted/)).
- Each channel can be switched on or off by the team ([enable subscribers](https://support.atlassian.com/statuspage/docs/enable-subscribers/)).
- **iCal: no calendar feed or calendar subscription was found.** No support article mentions one, the page settings in
  the API have no field for one ([REST API reference](https://developer.statuspage.io/)), and `/history.ics` on Atlassian's own page returned 404. Treated as absent.
- **RSS and Atom** are at `/history.rss` and `/history.atom`, with 25 entries each on Atlassian's own page. An entry
  is one incident, with its updates as HTML, newest first ([live JSON](https://metastatuspage.com/api/v2/incidents.json)). Whether private pages serve them is UNCONFIRMED.

### 5.2 Which event reaches which channel

From [notification event triggers](https://support.atlassian.com/statuspage/docs/notification-event-triggers/):

| Event | Email | SMS | Webhook | Slack |
|---|---|---|---|---|
| Incident created | yes | yes | yes | yes |
| Incident updated | yes | no | yes | yes |
| Incident resolved | yes | yes | yes | yes |
| Maintenance created | yes | yes | yes | yes |
| Maintenance in progress | yes | yes | yes | yes |
| Maintenance, other updates | yes | no | yes | yes |
| Maintenance completed | yes | yes | yes | yes |
| Postmortem published | yes | no | yes | yes |
| Component status change | no | no | yes | yes |

The table has no Teams column, so Teams is UNCONFIRMED per event.

### 5.3 What someone can subscribe to

- The whole page; chosen components; or one incident, from the moment they subscribe. Incident subscriptions do not
  exist for Slack ([REST API reference](https://developer.statuspage.io/)).
- **Component subscriptions:** Business and up, Growth and up, and ASP, where they are off by default
  ([pricing page](https://www.atlassian.com/software/statuspage/pricing), [enable component subscriptions](https://support.atlassian.com/statuspage/docs/enable-component-subscriptions/)).
- When an incident later spreads to a new component, that component's subscribers get the latest update
  ([enable component subscriptions](https://support.atlassian.com/statuspage/docs/enable-component-subscriptions/)).
- Turning the feature off makes every component subscriber a whole-page subscriber
  ([enable component subscriptions](https://support.atlassian.com/statuspage/docs/enable-component-subscriptions/)).

### 5.4 Signing up, confirming and leaving

- **Email:** a confirmation link, valid for 90 days ([enable subscribers](https://support.atlassian.com/statuspage/docs/enable-subscribers/)).
- **Skipping confirmation no longer works for email.** The API reference and one support article still say paid pages
  can skip it; staff said on 2024-02-29 that every recipient must opt in ([staff post](https://community.atlassian.com/forums/discussion/2624654/change-to-skip-confirmation-notification-option-in-statuspage)), and the import
  article agrees ([import subscribers via csv](https://support.atlassian.com/statuspage/docs/import-subscribers-via-csv/)). Teams with internal pages complained in the comments.
- **SMS:** the sources disagree. The support article says US numbers reply YES and others tap a link, then says others
  need no YES ([enable subscribers](https://support.atlassian.com/statuspage/docs/enable-subscribers/)). A 2024 staff post says a one-time code is typed on the page
  ([staff post](https://community.atlassian.com/forums/discussion/2802595/subscribing-or-unsubscribing-to-statuspage-updates-via-phone-number)).
- **Managing an existing email subscription** needs a one-time code since 2024-03-11 ([staff post](https://community.atlassian.com/forums/discussion/2634169/recent-subscriber-notification-changes-and-faqs)). Before
  that, anyone who knew an address could unsubscribe it ([STATUS-719](https://jira.atlassian.com/browse/STATUS-719)).
- Self sign-up is protected by reCAPTCHA ([enable subscribers](https://support.atlassian.com/statuspage/docs/enable-subscribers/)).
- **Leaving:** email by the unsubscribe or manage link; SMS by replying STOP or by a link; Slack from the message, the
  page or by removing the app; webhook by the `unsubscribe` URL in each payload ([enable subscribers](https://support.atlassian.com/statuspage/docs/enable-subscribers/),
  [enable webhook notifications](https://support.atlassian.com/statuspage/docs/enable-webhook-notifications/)).
- One person on a mailing list can unsubscribe the whole list ([enable subscribers](https://support.atlassian.com/statuspage/docs/enable-subscribers/)).

### 5.5 Quarantine

From [view quarantined subscribers](https://support.atlassian.com/statuspage/docs/view-quarantined-subscribers/). Not available on ASP.

- Email: on a permanent failure or a spam complaint. SMS: on a permanent failure. Webhook: after 10 failed requests
  over about an hour; its contact address is told.
- Quarantined subscribers get nothing and do not count against the plan. They are deleted after 90 days.
- The team can reactivate or remove them, one by one or in bulk. The person can also subscribe again.

### 5.6 Import, export and staff-added subscribers

- **CSV import** for email, SMS and webhook, with an optional list of component codes. Importing an existing subscriber
  overwrites their components. Slack cannot be imported ([import subscribers via csv](https://support.atlassian.com/statuspage/docs/import-subscribers-via-csv/)).
- **Export** of email, SMS and webhook subscribers as CSV or JSON, sent by email. Slack cannot be exported
  ([export subscribers](https://support.atlassian.com/statuspage/docs/export-subscribers/)).
- **Add one** email or SMS subscriber by hand ([add single subscribers](https://support.atlassian.com/statuspage/docs/add-single-subscribers/)); webhooks through the API ([REST API reference](https://developer.statuspage.io/)).

### 5.7 Email, SMS and webhook delivery

- **Custom From and Reply-To address.** Needs a TXT record for ownership, an SPF include, a DKIM record (Mailgun) and
  three CNAME records (SendGrid). Until they verify, mail comes from a statuspage.io address ([configure your dns](https://support.atlassian.com/statuspage/docs/configure-your-dns/)).
  Records are checked every hour.
- **Email look:** logo, the page's colours, and a Markdown footer. A test email can be sent
  ([customize email notifications](https://support.atlassian.com/statuspage/docs/customize-email-notifications/)). Changing the layout is not documented.
- **Redundancy:** two email providers (Mailgun, SendGrid) and two SMS providers (Twilio, Plivo)
  ([features](https://www.atlassian.com/software/statuspage/features/notifications)).
- **SMS** is fully supported in eleven countries: US, Canada, Great Britain, Australia, Israel, Belgium, Sweden,
  Switzerland, Norway, Poland and Germany. Others vary; Japan and India have known problems
  ([sms delivery supported countries](https://support.atlassian.com/statuspage/docs/sms-delivery-supported-countries/)).
- **Webhook payload** ([enable webhook notifications](https://support.atlassian.com/statuspage/docs/enable-webhook-notifications/)). Common part: `meta` (`unsubscribe`, `documentation`) and
  `page` (`id`, `status_indicator`, `status_description`). Then one of:
  - `component_update` (`created_at`, `new_status`, `old_status`, `id`, `component_id`) with `component`
    (`created_at`, `id`, `name`, `status`);
  - `incident`, with the incident fields, `organization_id` and all `incident_updates`.
- No webhook signature is documented, and Atlassian says its sending IP addresses can change
  ([enable webhook notifications](https://support.atlassian.com/statuspage/docs/enable-webhook-notifications/)).
- **Teams** needs a Workflows webhook URL ([set up microsoft teams integration](https://support.atlassian.com/statuspage/docs/set-up-microsoft-teams-integration/)).

---

## 6. Automation, integrations and metrics

### 6.1 Email automation

From [get started with email automation](https://support.atlassian.com/statuspage/docs/get-started-with-email-automation/):

- Each component has a secret email address. A subject with "DOWN" sets major outage; "UP" sets operational.
- Adding `+partial_outage` or `+degraded_performance` to the address sets that state instead. Such an address can never
  set the component back to operational.
- Mail is ignored while an incident or maintenance is open on the page. With component subscriptions on, it is ignored
  only for the components in the open incident.
- Mail is handled in order; events should be at least a minute apart. Atlassian calls email far less reliable than the
  API ([know when to automate your status page](https://support.atlassian.com/statuspage/docs/know-when-to-automate-your-status-page/)).

### 6.2 Integrations

| Integration | What it does | Source |
|---|---|---|
| Opsgenie | Two-way: alerts create and close incidents, incidents create alerts, notes become updates | [set up an opsgenie integration](https://support.atlassian.com/statuspage/docs/set-up-an-opsgenie-integration/) |
| PagerDuty | Rules per service: degrade components; create, update and resolve incidents from templates; wait for acknowledgement; merge several alerts; ignore during maintenance | [set up a pagerduty integration](https://support.atlassian.com/statuspage/docs/set-up-a-pagerduty-integration/) |
| VictorOps | Creates incidents, updates components | [know when to automate your status page](https://support.atlassian.com/statuspage/docs/know-when-to-automate-your-status-page/) |
| xMatters | Creates incidents, updates components | [know when to automate your status page](https://support.atlassian.com/statuspage/docs/know-when-to-automate-your-status-page/) |
| Pingdom | Email alerts set components; also a metric source | [set up pingdom alerts parsing](https://support.atlassian.com/statuspage/docs/set-up-pingdom-alerts-parsing/) |
| New Relic | Email alerts set components; also a metric source | [set up new relic alerts parsing](https://support.atlassian.com/statuspage/docs/set-up-new-relic-alerts-parsing/) |
| Pingometer | Sets components through the API | [set up a pingometer integration](https://support.atlassian.com/statuspage/docs/set-up-a-pingometer-integration/) |
| Datadog | Metric source only | [add a datadog metric](https://support.atlassian.com/statuspage/docs/add-a-datadog-metric/) |
| Librato | Metric source; ended 2026-01-31 | [add a librato metric](https://support.atlassian.com/statuspage/docs/add-a-librato-metric/) |
| Slack, for the team | Posts page activity to channels, filtered by type and component | [set up a slack integration](https://support.atlassian.com/statuspage/docs/set-up-a-slack-integration/) |
| Microsoft Teams, for the team | Posts page events to a channel, on every page type | [staff post](https://community.atlassian.com/forums/discussion/2618566/announcing-new-statuspage-integrations) |
| Jira | Create, link and update incidents from an issue | [set up the jira software integration](https://support.atlassian.com/statuspage/docs/set-up-the-jira-software-integration/) |
| Jira Service Management | Notices on the customer portal; link and update incidents from an issue. Not meant for ASP | [set up a jira service management integration](https://support.atlassian.com/statuspage/docs/set-up-a-jira-service-management-integration/) |
| Zendesk | Status in Support, Chat and Guide | [integrate with zendesk](https://support.atlassian.com/statuspage/docs/integrate-with-zendesk/) |
| Intercom | Listed; no article found, so what it does is UNCONFIRMED | [integrations](https://www.atlassian.com/software/statuspage/integrations) |
| Twitter | Tweets on updates, with a prefix and a card image | [post incidents to twitter](https://support.atlassian.com/statuspage/docs/post-incidents-to-twitter/) |
| Localize | Page translation (§8.3) | [translate pages with localize](https://support.atlassian.com/statuspage/docs/translate-pages-with-localize/) |
| Google Analytics | A tracking code on the page | [change page settings](https://support.atlassian.com/statuspage/docs/change-page-settings/) |

- Whether posting to Twitter/X still works on X's current API is UNCONFIRMED. The article still describes it.
- There is no official Terraform provider; a community one exists
  ([sbecker59/statuspage](https://github.com/sbecker59/terraform-provider-statuspage)).
- **Statuspage does no monitoring.** Atlassian says so, and advises against full automation, because of false alarms
  and flapping ([know when to automate your status page](https://support.atlassian.com/statuspage/docs/know-when-to-automate-your-status-page/)).

### 6.3 System metrics

- **Sources:** Pingdom (uptime and response time), New Relic APM (response time, throughput, Apdex, error rate and
  others), Datadog (a query) and the page's own data sent to the API ([add a pingdom metric](https://support.atlassian.com/statuspage/docs/add-a-pingdom-metric/),
  [add a new relic metric](https://support.atlassian.com/statuspage/docs/add-a-new-relic-metric/), [add a datadog metric](https://support.atlassian.com/statuspage/docs/add-a-datadog-metric/), [what are system metrics](https://support.atlassian.com/statuspage/docs/what-are-system-metrics/)).
- **Display settings:** name, suffix, description, y-axis minimum, maximum and hidden values, decimal places, visible or
  hidden. New provider metrics start hidden ([add a pingdom metric](https://support.atlassian.com/statuspage/docs/add-a-pingdom-metric/), [REST API reference](https://developer.statuspage.io/)).
- **Transforms** for provider metrics: average, count, max, min, sum ([REST API reference](https://developer.statuspage.io/)).
- **On ASP** metrics are granted to users and groups like components ([what are system metrics](https://support.atlassian.com/statuspage/docs/what-are-system-metrics/)).
- Chart ranges other than "Day" are not listed in the text read. UNCONFIRMED.

---

## 7. Team and viewer access

### 7.1 The team

- Team members sign in with an Atlassian account. The team allowance is shared by all the organisation's pages
  ([add team members](https://support.atlassian.com/statuspage/docs/add-team-members/)).
- **Levels:** product admin and product user, plus site admin and billing admin in Atlassian administration. Which
  action belongs to which level is shown by icons that did not survive as text, so the exact matrix is UNCONFIRMED
  ([what user permissions can i grant](https://support.atlassian.com/statuspage/docs/what-user-permissions-can-i-grant/)).
- **Page permissions:** which pages a member manages. All plans, once the organisation has two or more pages
  ([set up page permissions](https://support.atlassian.com/statuspage/docs/set-up-page-permissions/)).
- **Role-based access control:** three roles per page: manage incidents, manage maintenances, configure page. A member
  with a page but no role can only read. Business, Corporate, Enterprise and ASP
  ([set up role based access control](https://support.atlassian.com/statuspage/docs/set-up-role-based-access-control/)).
- **SSO:** SAML or Google, set up in Atlassian administration, and it needs an Atlassian Guard Standard subscription.
  Statuspage users on plans above Free and Hobby are not billed for Guard
  ([migrate to an atlassian account while using single sign on](https://support.atlassian.com/statuspage/docs/migrate-to-an-atlassian-account-while-using-single-sign-on/)).
- **Two-step verification and password rules** come from the Atlassian account and Guard
  ([benefits of an atlassian account](https://support.atlassian.com/statuspage/docs/benefits-of-an-atlassian-account/)).
- Sessions end after a month, and that cannot be changed ([account security information](https://support.atlassian.com/statuspage/docs/account-security-information/)).
- **Activity log:** team changes, component changes (including automatic ones), incidents, maintenances, automatic
  transitions and postmortems ([view the activity log](https://support.atlassian.com/statuspage/docs/view-the-activity-log/)). Changes to metrics are not logged, and there is no export or
  API; both are open requests (`STATUS-131`, `STATUS-94`, [staff post](https://community.atlassian.com/forums/discussion/2656017/statuspage-activity-logs)). How long it is kept is UNCONFIRMED.
- **Support access:** Atlassian staff need a grant to view a page. It lasts 24 hours and is written to the activity log
  ([customer data access grants information](https://support.atlassian.com/statuspage/docs/customer-data-access-grants-information/)).

### 7.2 Viewers

- **Private pages:** SAML 2.0 single sign-on on every private plan ([require saml for private pages](https://support.atlassian.com/statuspage/docs/require-saml-for-private-pages/)), or an IP
  allowlist in CIDR form from Growth up ([set up ip allowlisting authentication](https://support.atlassian.com/statuspage/docs/set-up-ip-allowlisting-authentication/)). Allowlisted viewers cannot use the
  API.
- **Audience-specific pages:** each user has a password, sent by email, or signs in by SAML. Support must switch SAML
  on, and it rules out a custom domain ([require saml for audience specific pages](https://support.atlassian.com/statuspage/docs/require-saml-for-audience-specific-pages/)).
- **Users and groups:** components and metrics are granted to groups and to single users. Groups can map to identity
  provider groups through an external identifier. The team can preview the page as a user
  ([manage audience specific groups and users](https://support.atlassian.com/statuspage/docs/manage-audience-specific-groups-and-users/), [REST API reference](https://developer.statuspage.io/)).
- **Users** can be imported and exported as CSV ([import users for audience specific pages](https://support.atlassian.com/statuspage/docs/import-users-for-audience-specific-pages/),
  [export users for audience specific pages](https://support.atlassian.com/statuspage/docs/export-users-for-audience-specific-pages/)).
- An ASP viewer sees, and is told about, only incidents that touch their components
  ([audience specific page example](https://support.atlassian.com/statuspage/docs/audience-specific-page-example/)).

---

## 8. Look, domains and embedding

### 8.1 Domain and TLS

- Every page has a `statuspage.io` subdomain. A custom domain uses a CNAME, plus a TXT record if a CDN hides the CNAME
  ([set a custom domain and ssl](https://support.atlassian.com/statuspage/docs/set-a-custom-domain-and-ssl/)).
- **Who can use one:** public pages except Free; ASP without SSO; not private pages; not trials. A staff post says
  private pages can when IP allowlisting is on ([staff post](https://community.atlassian.com/forums/discussion/2615977/ssl-a-complete-read)), which conflicts. UNCONFIRMED.
- **TLS** is free, on a shared Let's Encrypt certificate. Customers cannot bring their own ([staff post](https://community.atlassian.com/forums/discussion/2615977/ssl-a-complete-read)).
- Swapping to a new domain without downtime needs a support ticket ([staff post](https://community.atlassian.com/forums/discussion/2902481/swapping-your-existing-custom-domain-in-statuspage)).
- Atlassian advises a separate domain, so that the page survives a DNS failure of the main one
  ([set a custom domain and ssl](https://support.atlassian.com/statuspage/docs/set-a-custom-domain-and-ssl/)).

### 8.2 Branding

- Logo or cover image, favicon, headline, description and twelve colours ([change a page headline](https://support.atlassian.com/statuspage/docs/change-a-page-headline/), [REST API reference](https://developer.statuspage.io/)).
- **Custom CSS** from Startup or Starter; **custom HTML header and footer, with JavaScript,** from Business or Growth.
  Both need a custom domain on public pages ([pricing page](https://www.atlassian.com/software/statuspage/pricing), [use custom css on a status page](https://support.atlassian.com/statuspage/docs/use-custom-css-on-a-status-page/),
  [use custom html on a status page](https://support.atlassian.com/statuspage/docs/use-custom-html-on-a-status-page/)).
- Changing the page's structure (fewer days of history, status names, section order) is done with published snippets
  ([css and javascript snippets for customizations](https://support.atlassian.com/statuspage/docs/css-and-javascript-snippets-for-customizations/)). There are no settings for these.
- **"Powered by" line:** no setting removes it. Staff suggest custom CSS or JS on Business, and say it may stay in
  emails ([thread](https://community.atlassian.com/forums/discussion/3233449/remove-powered-by-atlassian-statuspage-on-site-and-emails)).
- Pages adapt to phones ([customisation](https://www.atlassian.com/software/statuspage/features/customization)).
- **Accessibility:** a ticket asking for WCAG 2.1 AA was closed as timed out ([STATUS-415](https://jira.atlassian.com/browse/STATUS-415)).
- **Page settings:** support URL, website URL, time zone, default SMS country, hide from search engines
  ([change page settings](https://support.atlassian.com/statuspage/docs/change-page-settings/)).
- **Page analytics:** page views and subscriber counts over one, three or six months, on all plans
  ([what are page analytics](https://support.atlassian.com/statuspage/docs/what-are-page-analytics/)).

### 8.3 Languages

- There is no built-in translation. The page uses a **Localize** account the customer pays for. It needs an active paid
  public page with a custom domain, or a private page from Growth up ([translate pages with localize](https://support.atlassian.com/statuspage/docs/translate-pages-with-localize/)). Translated
  notifications are not documented.

### 8.4 Embedding

- **Status embed:** a script that shows a coloured flag while an incident or maintenance is active, and nothing
  otherwise. It shows the most severe incident and a count of the others. Position and four colours can be set. Public
  pages only ([create and configure the recommended status embed](https://support.atlassian.com/statuspage/docs/create-and-configure-the-recommended-status-embed/)).
- **Build your own** from the Status API; Atlassian names an npm widget as an example ([build your own status embed](https://support.atlassian.com/statuspage/docs/build-your-own-status-embed/)).
- **JavaScript library:** `https://cdn.statuspage.io/se-v2.js` ([Status API](https://metastatuspage.com/api)).

---

## 9. Public Status API (`/api/v2`)

Every page serves these paths. The documentation is itself served by every page at `/api`
([example](https://metastatuspage.com/api)). Shapes below are from the live JSON of Atlassian's own page, because **the
documented examples are older than what is served** ([live JSON](https://metastatuspage.com/api/v2/incidents.json)).

### 9.1 Endpoints

| Path | Top-level keys after `page` | Returns |
|---|---|---|
| `/api/v2/summary.json` | `components`, `incidents`, `scheduled_maintenances`, `status` | Components, unresolved incidents, upcoming and active maintenances, overall status |
| `/api/v2/status.json` | `status` | Overall status |
| `/api/v2/components.json` | `components` | All components and groups |
| `/api/v2/incidents.json` | `incidents` | The 50 most recent |
| `/api/v2/incidents/unresolved.json` | `incidents` | Investigating, identified or monitoring |
| `/api/v2/scheduled-maintenances.json` | `scheduled_maintenances` | The 50 most recent |
| `/api/v2/scheduled-maintenances/upcoming.json` | `scheduled_maintenances` | Status `scheduled` |
| `/api/v2/scheduled-maintenances/active.json` | `scheduled_maintenances` | `in_progress` or `verifying` |

- **Not documented, but served:** `/api/v2/incidents/{id}.json` (`page`, `incident`),
  `/api/v2/components/{id}.json` (`page`, `component`), `/incidents/{id}.json` (one incident, more fields) and
  `/history.json`. Do not count on them.
- **Headers seen on `summary.json`:** `Content-Type: application/json; charset=utf-8`,
  `Access-Control-Allow-Origin: *`, an `ETag`, and `Cache-Control: max-age=0, private, must-revalidate`.
- **Private and trial pages** need the API key and refuse CORS
  ([what are the different apis under statuspage](https://support.atlassian.com/statuspage/docs/what-are-the-different-apis-under-statuspage/)).

### 9.2 Shapes

Times are ISO 8601 with milliseconds and an offset. IDs are 12-character strings.

```text
page        id, name, url, time_zone, updated_at
status      indicator (none | minor | major | critical), description
component   id, name, status, created_at, updated_at, position, description (null), showcase,
            start_date (YYYY-MM-DD or null), group_id (null), page_id, group (bool), only_show_if_degraded
            components: [child ids]          -- only on a group
incident    id, name, status, created_at, updated_at, monitoring_at (null), resolved_at (null), impact,
            shortlink, started_at, page_id, incident_updates[], components[], reminder_intervals (null)
maintenance the incident keys without reminder_intervals, plus scheduled_for, scheduled_until
update      id, status, body, incident_id, created_at, updated_at, display_at,
            affected_components (null, or [{code, name, old_status, new_status}]),
            deliver_notifications, custom_tweet (null), tweet_id (null)
```

- `incident_updates` is newest first. In `affected_components` the component's ID is called `code`, and its name
  carries the group's name as a prefix.
- Incident statuses seen or documented: `investigating`, `identified`, `monitoring`, `resolved`, `postmortem`.
  Maintenance: `scheduled`, `in_progress`, `verifying`, `completed`. Impact: `none`, `minor`, `major`, `critical`,
  `maintenance`.
- The documentation lists four component statuses and leaves out `under_maintenance`, which the Manage API has.
- **Missing from the documented examples but served:** `page.time_zone`, `started_at`, an incident's `components`, and
  an update's `affected_components`, `deliver_notifications`, `custom_tweet` and `tweet_id`.
- Example of a full `status.json`:

```json
{
  "page": {
    "id": "y2j98763l56x",
    "name": "Atlassian Statuspage",
    "url": "http://metastatuspage.com",
    "time_zone": "America/Los_Angeles",
    "updated_at": "2026-12-23T00:26:25.544-08:00"
  },
  "status": { "indicator": "none", "description": "All Systems Operational" }
}
```

---

## 10. Manage API (REST, v1)

All from [REST API reference](https://developer.statuspage.io/) unless marked.

- **Base:** `https://api.statuspage.io/v1`. HTTPS only. JSON or form-encoded bodies.
- **Auth:** the header `Authorization: OAuth <api key>`. It is a plain key, not OAuth 2.0. The reference still shows
  `api_key` in the query string, which was due to end on 2026-06-30 ([create and manage api keys](https://support.atlassian.com/statuspage/docs/create-and-manage-api-keys/)).
- **Keys** belong to the organisation and have full read and write access; there is no read-only key
  ([what are the different apis under statuspage](https://support.atlassian.com/statuspage/docs/what-are-the-different-apis-under-statuspage/)). Only account owners create them. They expire in 1 to 365 days and
  are shown once ([create and manage api keys](https://support.atlassian.com/statuspage/docs/create-and-manage-api-keys/)).
- **Rate limit:** 1 request a second, measured over 60 seconds, per key. Too many gives 420 or 429.
- **Paging:** `page` and `per_page`; subscribers and incidents use `limit`. At most 100.

| Resource | Operations |
|---|---|
| Pages | list, get, update. No create or delete |
| Components | list, get, create, update, delete, uptime; add and remove access users and groups |
| Component groups | list, get, create, update, delete, uptime |
| Incidents (and maintenances) | list with search, get, create, update, delete; lists of unresolved, scheduled, upcoming and active maintenance |
| Incident updates | edit a past update. A new update is made by updating the incident |
| Incident subscribers | list, get, create, unsubscribe, resend confirmation |
| Postmortem | get, create, publish, revert, delete |
| Templates | list, create. **No get, update or delete** |
| Subscribers | list with search and filters, get, create, update components, unsubscribe one or many, resend confirmation to one or many, reactivate many, list unsubscribed, count, count by state |
| Metrics | list, get, update, delete; add points to one or many; reset data. **No way to read points** |
| Metric providers | list, get, create, update, delete; create and list their metrics. Types: Pingdom, NewRelic, Librato, Datadog, Self |
| Page access users | list, get, create, update, delete; their components and metrics |
| Page access groups | list, get, create, update, delete; their components |
| Status embed config | get, update |
| Users (team) | list, create, delete. **Not available to organisations on Atlassian accounts** |
| Permissions | get and set a user's pages and roles |

**No endpoint for:** the activity log, custom CSS and HTML, template groups, third-party components, integration rules,
page analytics, uptime edits, SAML settings, DNS checks, images.

---

## 11. What a customer can take out when leaving

| Data | Through the API | Another way | What is lost |
|---|---|---|---|
| Page settings | yes: name, colours, URLs, time zone, switches, logo addresses | | Custom CSS and HTML (copy by hand), Reply-To, SAML, DNS |
| Components and groups | yes, all fields and order | public JSON | Third-party links and overrides; the automation address unless the flag is on |
| Component status history | in part: old and new status in each incident update | | Changes made outside incidents, except as uptime totals |
| Uptime | totals per component for any range up to 6 months; a one-day range should give one day | `/uptime` page | Which figures were edited by hand |
| Incidents and updates | yes, all, 100 a page, with impact, override, times and metadata | public JSON has the last 50 | Who wrote each update |
| Postmortems | yes, in the incident or on their own | | |
| Maintenances | yes, with all automation flags | public JSON has the last 50 | |
| Templates | yes: title, body, status, components, switches, group ID | | Names of template groups |
| Email subscribers | yes: address, components, created date, state | CSV or JSON export | Proof of consent beyond the created date |
| SMS subscribers | yes: number, country, components | CSV or JSON export | The same |
| Webhook subscribers | yes: endpoint, contact address, components | CSV or JSON export | |
| Slack subscribers | no: only the workspace name and a masked channel name | none | They must subscribe again |
| Teams subscribers | listed and counted; whether the URL is returned is UNCONFIRMED | not named in the export article | Plan for subscribing again |
| Quarantined and unsubscribed | yes, by filter and by its own list | app | |
| Metric definitions | yes | | Provider keys |
| Metric data points | **no read endpoint** | none found | All history. Take it from the original source |
| ASP users and groups | yes, with components and metrics | CSV export of users | Passwords |
| Team members | not on Atlassian accounts | Atlassian administration | Roles can be read per known user ID |
| Activity log | no | none ([staff post](https://community.atlassian.com/forums/discussion/2656017/statuspage-activity-logs)) | All of it |
| Integration rules | no; a request to back up PagerDuty rules is open ([STATUS-1035](https://jira.atlassian.com/browse/STATUS-1035)) | copy by hand | |
| Page analytics | no | none found | All of it |

Sources: [REST API reference](https://developer.statuspage.io/), [export subscribers](https://support.atlassian.com/statuspage/docs/export-subscribers/), [export users for audience specific pages](https://support.atlassian.com/statuspage/docs/export-users-for-audience-specific-pages/), [live JSON](https://metastatuspage.com/api/v2/incidents.json).

- **Time to export.** At 60 requests a minute and 100 rows a page, 25,000 subscribers take 250 requests: about four
  minutes. Uptime day by day is one request per component per day: 50 components for 90 days take 75 minutes.
- **A known fault to avoid:** with the search parameter `q`, the subscriber list returns wrong components
  ([STATUS-671](https://jira.atlassian.com/browse/STATUS-671)). Do not use it for an export.
- **Do it before cancelling.** Cancelling can make a page inactive at once ([cancel your subscription](https://support.atlassian.com/statuspage/docs/cancel-your-subscription/)). Whether the
  API still answers after that is UNCONFIRMED.
- **Other tools already import from it**, such as openstatus
  ([guide](https://www.openstatus.dev/guides/migrate-from-atlassian-statuspage)).

---

## 12. Outages and complaints

**Outages**, from Atlassian's own page. Times are as published.

- **2026-02-02 to 2026-02-23: system metrics were off for three weeks**, while the feature was rebuilt; Librato, whose
  platform had ended, was being removed at the same time ([incident](https://metastatuspage.com/incidents/5qz1439fhrtp)). A second metrics fault ran from
  2026-02-25 to 2026-03-13 ([incident](https://metastatuspage.com/incidents/h9mms36bdtnz)).
- **2026-02-02:** a clean-up of old API keys also disabled new ones. API integrations failed for nearly eight hours
  ([incident](https://metastatuspage.com/incidents/ctw5xv6t643h)).
- **2026-11-17:** new maintenances could not be created in the app for about 20 minutes; the API still worked
  ([incident](https://metastatuspage.com/incidents/3jytq8tr7tg1)).
- **2025-10-20:** an AWS us-east-1 failure caused login trouble in the management app ([incident](https://metastatuspage.com/incidents/6g5cq9g3cqzc)).
- **2025-02-13 to 2025-03-11:** `statuspage.io` did not resolve for some users in Brazil ([staff post](https://community.atlassian.com/forums/discussion/2951025/mitigation-steps-for-statuspage-io-domain-isp-issues-in-brazil)).
- **2022-11-09:** notifications were not sent for about half an hour; none were lost ([incident](https://metastatuspage.com/incidents/4y8prntzf9np)).
- **2022-04:** the Atlassian site outage also took down some Statuspage customers for days
  ([incident](https://metastatuspage.com/incidents/pw6358jnkb85),
  [review](https://www.atlassian.com/engineering/post-incident-review-april-2022-outage)).
- Atlassian gives no guarantee during a DDoS attack, and says losing a whole region would cost hours of recovery and
  some data ([account security information](https://support.atlassian.com/statuspage/docs/account-security-information/)).

**Complaints:**

- The fixed 60-minute reminder, no calendar, no notice without a time (§4.3).
- Forced opt-in for internal staff lists ([comments](https://community.atlassian.com/forums/discussion/2624654/change-to-skip-confirmation-notification-option-in-statuspage)).
- Slack messages with a large advertisement ([comments](https://community.atlassian.com/forums/discussion/1510473/new-feature-slack-notifications-for-statuspage)).
- Teams messages through a webhook not arriving ([STATUS-957](https://jira.atlassian.com/browse/STATUS-957), open).
- `only_show_if_degraded` ignored on ASP ([STATUS-945](https://jira.atlassian.com/browse/STATUS-945), open).
- The "Manage maintenances" role could not schedule maintenance without "Manage incidents" ([STATUS-567](https://jira.atlassian.com/browse/STATUS-567), closed as
  timed out).
- RSS feeds that fail validation ([STATUS-870](https://jira.atlassian.com/browse/STATUS-870), closed as timed out).
- The published OpenAPI document does not build a working client ([STATUS-871](https://jira.atlassian.com/browse/STATUS-871), open).
- The activity log cannot be exported ([staff post](https://community.atlassian.com/forums/discussion/2656017/statuspage-activity-logs)).

---

## 13. Conflicts and unknowns

| Topic | What the sources say |
|---|---|
| Subscriber limits | The pricing page has Startup 1,000 and Business 5,000. A 2024-12-15 community article says 500 and 2,000 ([article](https://community.atlassian.com/forums/discussion/2895887/how-to-choose-the-perfect-statuspage-plan-for-your-business)). The pricing page is used |
| Custom domain on Free | The features page says all plans have one; the support article and the pricing page say Free does not. The latter are used |
| Custom domain on private pages | Support article: no. Staff post: yes, with IP allowlisting |
| Skipping email confirmation | API reference: possible on paid pages. Staff: no longer possible |
| SMS confirmation | Three different descriptions (§5.4) |
| Old API key deadline | Support article: 2026-06-30. Staff post: 2026-05-15 |
| Uptime edit fields | "Degraded performance" in the text, partial outage in the formula |
| UNCONFIRMED, matters for the plan | Overall status text and `indicator` under maintenance; which channels get the 60-minute reminder; Teams events; whether Teams URLs can be exported; the team permission matrix; activity log retention; ASP allowance per extra tier; an SLA |

---

## 14. Feature table

One row per feature. **Lowest plan** gives the public plan, then the private plan, then ASP where they differ. "All"
means the pricing FAQ lists it for every plan. "No gate stated" means no source ties it to a plan. Sources are the
short names of the articles linked above, under `support.atlassian.com/statuspage/docs/`; "API" is
developer.statuspage.io; "pricing" is the pricing page.

### Pages and plans

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-1 | Public page | Anyone can view the status page | Free | Free: 2 pages per organisation | add-a-new-status-page; what-do-i-get-on-a-free-plan |
| SP-2 | Private page | Only authenticated viewers can see it | Starter | 50 to 5,000 employees; no Slack subscription, no status embed | pricing; add-a-new-status-page |
| SP-3 | Audience-specific page | Each viewer sees only their components, metrics and incidents | ASP, $300 | 500 users, 10 groups at the base price | what-are-audience-specific-pages; audience-specific-page-pricing |
| SP-4 | Several pages in one organisation | One team runs many pages from a page switcher | Free | Each page billed on its own | add-a-new-status-page; update-your-billing-plan |
| SP-5 | Trial page | Build a page before it is public | Trial | Public: no time limit, 25 subscribers. Private and ASP: 30 days | what-do-i-get-on-a-free-trial |
| SP-6 | Switch page type | Change public, private or audience-specific | All | Only in trial; later through support | switch-your-trial-page-type |
| SP-7 | Page deletion with a waiting period | A deletion request can be cancelled; admins are emailed | No gate stated | 60 days | delete-a-page-or-organization |

### Components

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-8 | Components | Named parts of the service, each with a status | All | Free 25; otherwise 1,100 | create-a-component; pricing |
| SP-9 | Component description | Explanatory text for each component | All |  | create-a-component |
| SP-10 | Five component statuses | Operational, under maintenance, degraded, partial outage, major outage | All | Fixed list | what-is-a-component |
| SP-11 | Component groups | One level of grouping | All | One group per component; no empty groups | create-a-component-group; API |
| SP-12 | Group description | Text on a group, set through the API | No gate stated |  | API |
| SP-13 | Component and group order | Drag to reorder | No gate stated |  | create-a-component-group |
| SP-14 | Status change without an incident | Set a component directly | No gate stated | Tells only webhook and Slack subscribers | what-is-a-component; notification-event-triggers |
| SP-15 | Show only when degraded | Hides a healthy component | Feature flag; plan UNCONFIRMED | Ignored on ASP when set through the API (STATUS-945) | API |
| SP-16 | Third-party components | Copies a vendor's status to the page | All | Vendor must be on the list | add-a-third-party-component |
| SP-17 | Third-party status override | Replace the copied status until cleared | All |  | add-a-third-party-component |
| SP-18 | Be listed as a third-party component | Other pages can show your status | No gate stated | Through support | add-a-third-party-component |
| SP-19 | Forgotten-component reminder | Emails the team when a component stays not operational | No gate stated | After 3, 6, 12 and 24 hours | update-personal-information-and-notifications |

### Overall status and uptime

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-20 | Computed overall status | One sentence and colour from all components | All | Cannot be set by hand | top-level-status-and-incident-impact-calculations |
| SP-21 | Uptime showcase, 90 days | 90 daily bars and a percentage per component | Not stated; UNCONFIRMED | 90 days, fixed | display-historical-uptime-of-components |
| SP-22 | Uptime history page | Months of uptime per component at `/uptime` | Not stated; UNCONFIRMED |  | display-historical-uptime-of-components |
| SP-23 | Weighted uptime formula | Major outage in full, partial outage at 30% | Not stated; UNCONFIRMED | Weight fixed; degraded and maintenance never count | display-historical-uptime-of-components |
| SP-24 | Component start date | Days before it are not counted | Not stated; UNCONFIRMED | Cannot pass recorded downtime | display-historical-uptime-of-components |
| SP-25 | Edit historical uptime | Correct a day's downtime by hand | Not stated; UNCONFIRMED | App only, no API | display-historical-uptime-of-components |
| SP-26 | Group uptime | Average of the group's children | Not stated; UNCONFIRMED | Only when a child has the showcase on | display-historical-uptime-of-components |
| SP-27 | Incident links on uptime bars | A day links to its incidents and maintenances | Not stated; UNCONFIRMED |  | display-historical-uptime-of-components |
| SP-28 | Uptime through the API | Percentage and outage seconds for a range | Not stated; UNCONFIRMED | Six months per call; showcase must be on | API |

### Incidents

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-29 | Incidents | Announce a problem on the page | All | 100 open at once; name 255 characters | create-an-incident; API |
| SP-30 | Incident lifecycle | Investigating, identified, monitoring, resolved | All | Fixed list | create-an-incident |
| SP-31 | Incident updates | A timeline of messages | All | 25,000 characters each | create-an-incident; API |
| SP-32 | Affected components with a new status | An update moves component statuses | All |  | create-an-incident |
| SP-33 | Edit a past update | Change its text or displayed time | No gate stated |  | API |
| SP-34 | Delete an incident | Removes it from the page | No gate stated |  | API; launch-your-status-page |
| SP-35 | Formatted incident text | Links, headings, images and more | No gate stated | A fixed set of HTML tags | add-html-tags-in-incident-messages |
| SP-36 | Computed incident impact | None, minor, major, critical, maintenance | All | From affected components | top-level-status-and-incident-impact-calculations |
| SP-37 | Impact override | Staff set the impact | No gate stated |  | top-level-status-and-incident-impact-calculations; API |
| SP-38 | Send-notifications choice per update | Tell subscribers or stay silent | All | Needs an affected component | create-an-incident; notification-event-triggers |
| SP-39 | Notification status per update | A bell shows sent, not sent or disabled | No gate stated |  | community post 2634169 |
| SP-40 | Incident templates | Pre-filled title, text, status, components and switches | All |  | create-an-incident-template; API |
| SP-41 | Template groups | Folders for templates | All | Not in the API | create-a-template-group |
| SP-42 | Template library | Sample wording to copy | All | Text only | incident-template-library |
| SP-43 | Template variables from PagerDuty | Mustache tags filled from an alert | No gate stated | PagerDuty only | pagerduty-mustache-tags |
| SP-44 | Backfilled incidents | Add a past incident silently | No gate stated | No components through the API | backfill-an-incident; API |
| SP-45 | Postmortems | A report on a resolved incident | No gate stated | Part of GitHub Markdown; resolved incidents only | create-a-postmortem |
| SP-46 | Postmortem drafts and revert | Autosaved draft; publish and take back | No gate stated |  | create-a-postmortem; API |
| SP-47 | Postmortem notification | Tell subscribers on publishing | No gate stated | Not SMS | notification-event-triggers; API |
| SP-48 | Open-incident reminders to the team | Default, list of hours, every N hours, or off | No gate stated | 1 to 24 hours; not for maintenance | API; community post 2478214 |
| SP-49 | Incident metadata | A free JSON object on an incident | No gate stated | Top-level values must be objects; API only | API |
| SP-50 | Incident page and short link | Every incident has its own address | All |  | Status API |
| SP-51 | Incident history page | Past incidents by month at `/history` | All |  | Status API; css-and-javascript-snippets-for-customizations |

### Scheduled maintenance

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-52 | Scheduled maintenance | Announce planned work with a start and an end | All | Needs a fixed time window | schedule-maintenance |
| SP-53 | Maintenance lifecycle | Scheduled, in progress, verifying, completed | All | Cannot be reopened; no cancelled status | schedule-maintenance |
| SP-54 | Notify on creation | Tells subscribers at once | All |  | schedule-maintenance |
| SP-55 | Subscriber reminder before the start | Email and SMS 60 minutes before | All | One reminder, time fixed | schedule-maintenance |
| SP-56 | Team reminder before the start | Email to the team | No gate stated | 3 hours before, fixed | update-personal-information-and-notifications |
| SP-57 | Automatic start | Moves to in progress at the start time | All |  | schedule-maintenance |
| SP-58 | Automatic completion | Moves to completed at the end time | All | Only from in progress or verifying | schedule-maintenance |
| SP-59 | Components to under maintenance at the start | Sets affected components | All |  | schedule-maintenance |
| SP-60 | Components to operational at the end | Resets affected components | All |  | schedule-maintenance |
| SP-61 | Notify at the automatic start | Tells email, SMS and webhook subscribers | All | A switch of its own | schedule-maintenance |
| SP-62 | Notify at the automatic end | Tells email, SMS and webhook subscribers | All | A switch of its own | schedule-maintenance |
| SP-63 | Tweets for maintenance | On creation, one hour before, start and end | All | Four switches | schedule-maintenance; API |
| SP-64 | Maintenance templates | Templates with maintenance statuses | All |  | create-a-template-group; API |
| SP-65 | Maintenance excluded from uptime | Planned work is not downtime | Not stated; UNCONFIRMED | Fixed | display-historical-uptime-of-components |

### Subscribers and notifications

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-66 | Email subscriptions | Notices by email | Free / Starter / ASP | Counted per address | pricing; enable-subscribers |
| SP-67 | SMS subscriptions | Notices by text message | Startup / Growth / ASP | 11 countries in full; not in trial | pricing; sms-delivery-supported-countries |
| SP-68 | Webhook subscriptions | A POST for incidents and component changes | Startup / Growth / ASP | 2xx within 30 s; no signature documented | enable-webhook-notifications |
| SP-69 | Slack subscriptions | A visitor connects a Slack channel | Free | Public pages only | enable-slack-subscriptions |
| SP-70 | Microsoft Teams subscriptions | A visitor pastes a Workflows webhook URL | Free | Public pages only | set-up-microsoft-teams-integration; community post 2618566 |
| SP-71 | RSS feed | Incident history at `/history.rss` | No gate stated | Not on ASP; 25 entries seen | API; Status API |
| SP-72 | Atom feed | Incident history at `/history.atom` | No gate stated | Not on ASP; 25 entries seen | API; Status API |
| SP-73 | Calendar (iCal) feed | **Absent.** No calendar view either | None |  | §5.1; community thread 1425995 |
| SP-74 | Channel switches | The team turns each channel on or off | No gate stated |  | enable-subscribers |
| SP-75 | Whole-page subscription | All incidents on the page | All |  | API |
| SP-76 | Component subscriptions | Subscribers choose components | Business / Growth / ASP | Off by default on ASP | enable-component-subscriptions |
| SP-77 | Single-incident subscription | Follow one incident | No gate stated | Not Slack | API |
| SP-78 | Late notice when an incident spreads | Subscribers of a newly affected component get the latest update | Business / Growth / ASP |  | enable-component-subscriptions |
| SP-79 | Email confirmation (double opt-in) | A link must be clicked | All | 90 days; cannot be skipped since 2024-02 | enable-subscribers; community post 2624654 |
| SP-80 | SMS confirmation | Reply, link or code | Startup / Growth / ASP | Sources disagree | enable-subscribers; community post 2802595 |
| SP-81 | Resend confirmation | To one or to all unconfirmed | No gate stated | API; email only | API |
| SP-82 | One-time code to manage a subscription | Stops others changing it | All | Email, since 2024-03-11 | community post 2634169 |
| SP-83 | Subscription management page | Change components or leave | All |  | enable-component-subscriptions |
| SP-84 | Unsubscribing | Link, STOP, Slack button or URL | All |  | enable-subscribers |
| SP-85 | Sign-up protection | reCAPTCHA and an SMS rate limit | All | 10 SMS sign-ups per IP address per 4 hours | enable-subscribers |
| SP-86 | Add one subscriber by hand | The team adds an email or a number | No gate stated | Must still confirm; not Slack | add-single-subscribers |
| SP-87 | Subscriber import | CSV of email, SMS and webhook | No gate stated | Overwrites existing component choices | import-subscribers-via-csv |
| SP-88 | Subscriber export | CSV or JSON, sent by email | No gate stated | Not Slack | export-subscribers |
| SP-89 | Subscriber search and filters | By text, type and state | No gate stated | `q` gives wrong components (STATUS-671) | API |
| SP-90 | Subscriber counts by type and state | Totals for each channel | No gate stated |  | API |
| SP-91 | Quarantine | Stops sending to failing addresses | No gate stated | Deleted after 90 days; not on ASP | view-quarantined-subscribers |
| SP-92 | Reactivate or remove in bulk | Manage quarantined subscribers | No gate stated |  | view-quarantined-subscribers |
| SP-93 | Webhook failure email | Tells the endpoint's contact | Startup / Growth / ASP | After 10 failures | view-quarantined-subscribers |
| SP-94 | Custom From address | Mail comes from the customer's domain | No gate stated | TXT, SPF, DKIM and three CNAME records | configure-your-dns |
| SP-95 | Custom Reply-To address | Replies go to a chosen address | No gate stated |  | customize-email-notifications |
| SP-96 | Domain record checks | Shows which DNS records are right | No gate stated | Checked every hour | configure-your-dns |
| SP-97 | Email branding | Logo, colours and a Markdown footer | No gate stated | Layout is fixed | customize-email-notifications |
| SP-98 | Test email | Send samples to check the look | No gate stated |  | customize-email-notifications |
| SP-99 | Provider redundancy | Two email and two SMS providers | All | Run by Atlassian | features/notifications |
| SP-100 | Twitter posts | Tweets on updates and postmortems | All | Works on today's X API: UNCONFIRMED | post-incidents-to-twitter |

### Automation and integrations

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-101 | Email automation | UP or DOWN mail sets a component | No gate stated | Ignored during open incidents and maintenance | get-started-with-email-automation |
| SP-102 | Opsgenie | Alerts and incidents in both directions | All | Opsgenie shuts down 2027-12-15 | set-up-an-opsgenie-integration |
| SP-103 | PagerDuty | Rules from services to components and incidents | All | Needs a full-access key | set-up-a-pagerduty-integration |
| SP-104 | VictorOps | Creates incidents, updates components | All |  | set-up-a-victorops-integration |
| SP-105 | xMatters | Creates incidents, updates components | All |  | set-up-an-xmatters-integration |
| SP-106 | Pingdom alerts | Alert mail sets a component | All | Down and up only | set-up-pingdom-alerts-parsing |
| SP-107 | New Relic alerts | Alert mail sets a component | All | Down and up only | set-up-new-relic-alerts-parsing |
| SP-108 | Pingometer | Sets a component through the API | All | Down and up only | set-up-a-pingometer-integration |
| SP-109 | Team activity in Slack | Page events to team channels, with filters | All | Incoming webhook | set-up-a-slack-integration |
| SP-110 | Team activity in Microsoft Teams | Page events to a team channel | All | Workflows webhook | set-up-microsoft-teams-integration |
| SP-111 | Jira | Create, link and update incidents from an issue | All | Same Atlassian site | set-up-the-jira-software-integration |
| SP-112 | Jira Service Management portal notice | Shows active events on the help portal | All | Not for ASP | set-up-a-jira-service-management-integration |
| SP-113 | Jira Service Management incident updates | Link an issue and send updates from it | All | Same Atlassian site | set-up-a-jira-service-management-integration |
| SP-114 | Zendesk | Status in Support, Chat and Guide | All |  | integrate-with-zendesk |
| SP-115 | Intercom | Status in Intercom | UNCONFIRMED | No article found | integrations page |
| SP-116 | Broken-integration email | Tells the team when a linked account fails | No gate stated |  | update-personal-information-and-notifications |

### System metrics

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-117 | Metrics on the page | Charts of live numbers | Free | 2, 5, 10, 25, 50 public; 5, 15, 35, 50 private; 30 ASP | pricing; what-are-system-metrics |
| SP-118 | Own metric data through the API | Send points with a time and a value | Free | One per 30 s, at least one per 5 minutes | what-are-system-metrics |
| SP-119 | Metric back-fill | Send past points | Free | 28 days | what-are-system-metrics |
| SP-120 | Pingdom metrics | Uptime and response time | Free |  | add-a-pingdom-metric |
| SP-121 | New Relic metrics | Response time, Apdex, errors and others | Free | APM only | add-a-new-relic-metric |
| SP-122 | Datadog metrics | Any query | Free |  | add-a-datadog-metric |
| SP-123 | Librato metrics | **Ended 2026-01-31** | None |  | add-a-librato-metric |
| SP-124 | Metric display settings | Suffix, axis limits, decimals, description, hidden | Free |  | add-a-pingdom-metric; API |
| SP-125 | Metric transforms | Average, count, max, min, sum | Free | Provider metrics only | API |

### Team access

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-126 | Team members | People who run the pages | Free | 2 to 50; shared by all pages | pricing; add-team-members |
| SP-127 | Admin and user levels | Product admin, product user, site admin, billing admin | All | Exact matrix UNCONFIRMED | what-user-permissions-can-i-grant |
| SP-128 | Page permissions | Which pages a member manages | All | Needs two or more pages | set-up-page-permissions |
| SP-129 | Role: manage incidents | Incidents and their templates | Business / Corporate / ASP | Per page | set-up-role-based-access-control |
| SP-130 | Role: manage maintenances | Maintenances and their templates | Business / Corporate / ASP | Per page | set-up-role-based-access-control |
| SP-131 | Role: configure page | Components, subscribers, apps, look and settings | Business / Corporate / ASP | Per page | set-up-role-based-access-control |
| SP-132 | Read-only member | A page without any role | Business / Corporate / ASP |  | set-up-role-based-access-control |
| SP-133 | Team SSO | SAML or Google sign-in | Startup / Starter / ASP | Needs Atlassian Guard Standard | pricing; migrate-to-an-atlassian-account-while-using-single-sign-on |
| SP-134 | Two-step verification for the team | From the Atlassian account | No gate stated | Enforcing it needs Guard | benefits-of-an-atlassian-account |
| SP-135 | Activity log | Who changed what | All | No metric changes, export or API | view-the-activity-log; community post 2656017 |
| SP-136 | Personal notification settings | Each member picks their admin emails | No gate stated |  | update-personal-information-and-notifications |
| SP-137 | Support access grants | Atlassian staff access is limited and logged | All | 24 hours each | customer-data-access-grants-information |

### Viewer access

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-138 | Viewer SSO on private pages | SAML 2.0 sign-in to view | Starter | Viewer count by plan | require-saml-for-private-pages |
| SP-139 | Viewer SSO on ASP | SAML with group mapping | ASP | Support turns it on; no custom domain | require-saml-for-audience-specific-pages |
| SP-140 | IP allowlist | Only listed addresses can view | Growth | Private pages only; no API for viewers | set-up-ip-allowlisting-authentication |
| SP-141 | ASP users with a password | An account per viewer | ASP | 500 at the base price | manage-audience-specific-groups-and-users |
| SP-142 | ASP groups | Share components and metrics with a group | ASP | 10 at the base price | manage-audience-specific-groups-and-users |
| SP-143 | Components and metrics per user | Grants beside or without groups | ASP |  | manage-audience-specific-groups-and-users; API |
| SP-144 | Preview as a user | See the page as that viewer does | ASP |  | manage-audience-specific-groups-and-users |
| SP-145 | ASP user import | CSV of users, groups and subscriptions | ASP | 20 MB, one at a time | import-users-for-audience-specific-pages |
| SP-146 | ASP user export | CSV of users and their access | ASP |  | export-users-for-audience-specific-pages |

### Look and settings

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-147 | statuspage.io subdomain | A ready address | Free |  | set-a-custom-domain-and-ssl |
| SP-148 | Custom domain | The customer's own address | Hobby / UNCONFIRMED / ASP | Not with ASP SSO; private pages disputed | set-a-custom-domain-and-ssl; pricing |
| SP-149 | Free TLS certificate | Issued automatically | Hobby / UNCONFIRMED / ASP | Own certificate not supported | set-a-custom-domain-and-ssl; community post 2615977 |
| SP-150 | Logo, cover image and favicon | Brand images | All |  | launch-your-status-page |
| SP-151 | Page headline and description | Text at the top | All |  | change-a-page-headline; API |
| SP-152 | Colours | Twelve page colours, shared with emails | All |  | API; customize-email-notifications |
| SP-153 | Custom CSS | An extra stylesheet | Startup / Starter / ASP | Needs a custom domain on public pages | use-custom-css-on-a-status-page; pricing |
| SP-154 | Custom HTML header and footer | Replace the header, add a footer | Business / Growth / ASP | Needs a custom domain on public pages | use-custom-html-on-a-status-page; pricing |
| SP-155 | Custom JavaScript | Scripts in the custom HTML | Business / Growth / ASP | Needs a custom domain on public pages | css-and-javascript-snippets-for-customizations; pricing |
| SP-156 | Web fonts | Google Fonts through custom CSS | Startup / Starter / ASP |  | add-google-fonts-to-a-status-page |
| SP-157 | Hiding the "Powered by" line | Through CSS or JS, not a setting | Business | May stay in emails | community thread 3233449 |
| SP-158 | Page translation | Through the Localize service | Hobby / Growth | Customer pays Localize; needs a custom domain on public pages | translate-pages-with-localize |
| SP-159 | Phone and tablet layout | The page adapts to the screen | All |  | features/customization |
| SP-160 | Time zone | For page times and notices | All |  | change-page-settings |
| SP-161 | Support and website links | Where the page sends visitors | All |  | change-page-settings |
| SP-162 | Hide from search engines | Asks search engines not to index | No gate stated |  | change-page-settings |
| SP-163 | Google Analytics code | The customer's own visit tracking | No gate stated |  | change-page-settings |
| SP-164 | Page analytics | Page views and subscribers over time | All | Up to 6 months | what-are-page-analytics |

### Embedding and APIs

| # | Feature | What it does | Lowest plan | Limits | Source |
|---|---|---|---|---|---|
| SP-165 | Status embed | A flag on the customer's site during events | All | Public pages; 50,000 requests a minute | create-and-configure-the-recommended-status-embed |
| SP-166 | Status embed settings | Position and four colours | All |  | create-and-configure-the-recommended-status-embed; API |
| SP-167 | Maintenance in the embed | Shown from 24 hours before the start | All |  | what-is-status-embed |
| SP-168 | Own embed and JavaScript library | Build a badge or banner from the API | All |  | build-your-own-status-embed; Status API |
| SP-169 | Status API: summary and status | `summary.json`, `status.json` | All | Not rate limited; private pages need a key | Status API |
| SP-170 | Status API: components | `components.json` | All |  | Status API |
| SP-171 | Status API: incidents | `incidents.json`, `incidents/unresolved.json` | All | 50 most recent | Status API |
| SP-172 | Status API: maintenances | All, upcoming and active | All | 50 most recent | Status API |
| SP-173 | Manage API | Change the page from code | All | 60 requests a minute per key | API |
| SP-174 | API keys | Named keys with an expiry and last use | All | 1 to 365 days; no read-only key; shown once | create-and-manage-api-keys |

**Total: 174 rows.**
