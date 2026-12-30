---
title: Raw 16 — Status page market research (hosted, open source, resilience, sign-in, notifications, privacy)
round: status-page
date: 2026-12-28
---

# Raw 16 — Status page market research (2026-12-28)

Research for a self-hosted status page fed by the [stainlex monitor](../../02-spec/f48-stainlex-monitor.md). Atlassian
Statuspage itself is covered in its own raw file. Every URL below was retrieved on **2026-12-28**. Anything not checked
against a primary source is marked **UNCONFIRMED**. Vendor pages are paraphrased. GitHub and npm figures come from their
public APIs on the same day. This page is immutable once committed; corrections go in a new raw file. The readable
summary is [status-others](../../03-competitor-reference/status-others.md).

---

## 1. Hosted products

### 1.1 What each does better than Atlassian, and one-line prices

"Better" is the vendor's own claim unless a fact is given. US dollars, monthly billing unless stated.

- **Instatus.** Claims its pages are static files on a CDN where Statuspage is "database-backed"; 72 languages built in;
  imports components, incidents, templates and subscribers from Statuspage
  ([comparison](https://instatus.com/vs/statuspage), [status pages](https://instatus.com/status-pages)).
  Price: free with 200 subscribers; Pro $20 with 5,000; Business $300 with 25,000 and SAML
  ([status pages](https://instatus.com/status-pages)).
- **Better Stack.** The page updates itself from the monitors behind it. There is no automatic import from Statuspage
  ([migration guide](https://betterstack.com/agent-setup/from-statuspage.md)). Price: free tier with 1 page and 10
  monitors; $34 per responder, or $29 billed yearly ([pricing](https://betterstack.com/pricing)). The price of extra
  pages is UNCONFIRMED.
- **incident.io.** The page is tied to the incident workflow in Slack or Teams. Page subscribers are unlimited on every
  plan. Price: Team $19 per user ($15 yearly), Pro $25, on-call extra ([pricing](https://incident.io/pricing)).
- **Status.io.** Served from Amazon CloudFront, separate from the customer's services ([home](https://status.io/)). Has
  a calendar feed. Price: $79 with 500 subscribers, $149 with 2,000, $349 with 5,000 and SSO, Enterprise from $999
  ([pricing](https://status.io/pricing)).
- **StatusPal.** Unlimited pages on every plan. Price: $46 with 500 subscribers, $99 with 1,000, $299 with 4,000
  ([pricing](https://www.statuspal.io/pricing)).
- **Sorry.** One address where a signed-in customer also sees incidents meant only for them ("Audiences"); one
  subscriber profile across pages ([home](https://www.sorryapp.com/)). Price: $99 with 1,000 subscribers; private page
  +$160 ([pricing](https://www.sorryapp.com/pricing/)).
- **Hund.** Built around automation: checks from several regions confirm a failure, then the page changes by itself
  ([home](https://hund.io/)). Price: by use, from $29 per 20 components; email subscribers free to 250, then $0.03 each
  ([pricing](https://hund.io/pricing)).
- **openstatus (hosted).** Same code as the open-source project. Price: Starter $30, Pro $100, Scale $500; SAML +$250
  ([pricing](https://www.openstatus.dev/pricing)).
- **Checkly.** Rules by check tag open an incident on the page. Price: $0, $9 or $30 for the Communicate product, with
  250 to 1,000 subscribers; automation from the Team plan ([pricing](https://www.checklyhq.com/pricing/),
  [docs](https://www.checklyhq.com/docs/communicate/status-pages/incidents/)).
- **UptimeRobot.** Price: Solo from $108 a year, 3 pages; Team $420 a year, 100 pages
  ([pricing](https://uptimerobot.com/pricing/)).
- **PagerDuty.** Posts can require approval by named reviewers
  ([docs](https://docs.pagerduty.com/incident-management/communicate/external-status-page)). Pages come with its
  incident plans, 250 subscribers on Professional ([pricing](https://www.pagerduty.com/pricing/)).
- **OneUptime (hosted).** Free with 1 page and 100 subscribers; Growth $22 per user; Scale $99 with SSO
  ([pricing](https://oneuptime.com/pricing)).
- **StatusCast.** Its pricing page now redirects to Xurrent, where a status page is an add-on or an Enterprise feature
  ([Xurrent](https://www.xurrent.com/pricing/incident-management-response)).

### 1.2 How hosted pages say they stay up

- Instatus: "Cached worldwide, apart from your servers" ([status pages](https://instatus.com/status-pages)).
- Status.io: redundant infrastructure in several regions, served from CloudFront ([home](https://status.io/)).
- Hund: several regions and zones, with essential services isolated ([home](https://hund.io/)).
- None of these claims was tested. Independent uptime figures are UNCONFIRMED.

### 1.3 Pattern in the prices

The plans above mostly step up on subscribers, SSO, private pages and removing branding. For a self-hosted page these are
software features with little running cost, apart from the messages sent (our reading).

---

## 2. Open source

### 2.1 Health of each project

| Project | Licence | Stars | Last release | Last push |
|---|---|---|---|---|
| [Uptime Kuma](https://github.com/louislam/uptime-kuma) | MIT | 96,012 | 2.5.13, 2026-12-01 | 2026-12-28 |
| [Upptime](https://github.com/upptime/upptime) | MIT | 17,242 | engine [v1.46.5](https://github.com/upptime/uptime-monitor/releases), 2026-10-25 | 2026-12-28 (bot) |
| [Cachet](https://github.com/cachethq/cachet) | own licence (2.8) | 15,274 | v2.4.1, 2023-11-07; 3.x unreleased | 2026-12-27 |
| [Gatus](https://github.com/TwiN/gatus) | Apache-2.0 | 13,240 | v5.38.0, 2026-10-28 | 2026-12-28 |
| [Checkmate](https://github.com/bluewave-labs/Checkmate) | AGPL-3.0 | 11,203 | v4.4.0, 2026-12-24 | 2026-12-27 |
| [openstatus](https://github.com/openstatusHQ/openstatus) | AGPL-3.0 | 9,334 | no GitHub releases | 2026-12-28 |
| [OneUptime](https://github.com/OneUptime/oneuptime) | Apache-2.0, except `ee/` | 7,926 | 18.7.6, 2026-12-18 | 2026-12-28 |
| [Kener](https://github.com/rajnandan1/kener) | MIT | 5,311 | v4.3.11, 2026-12-28 | 2026-12-28 |
| [UptimeFlare](https://github.com/lyc8503/UptimeFlare) | Apache-2.0 | 3,999 | no GitHub releases | 2026-12-20 |
| [cState](https://github.com/cstate/cstate) | MIT | 2,909 | 6.0.2, 2026-10-15 | 2026-12-28 |
| [Statusfy](https://github.com/juliomrqz/statusfy) | Apache-2.0 | 2,613 | v0.5.0, 2019-12-18 | 2022-06-12 (archived) |
| [Statping-ng](https://github.com/statping-ng/statping-ng) | GPL-3.0 | 1,993 | v0.93.0, 2025-06-04 | 2025-06-04 (stalled) |
| [Vigil](https://github.com/valeriansaliou/vigil) | MPL-2.0 | 1,956 | v1.29.1, 2026-12-28 | 2026-12-28 |

### 2.2 Kener

- **Shape.** A Svelte server. Needs Redis, and SQLite (default), PostgreSQL or MySQL
  ([database](https://kener.ing/docs/v4/setup/database-setup),
  [deployment](https://kener.ing/docs/v4/setup/deployment)). Hosted with Docker, or with Node.
- **Sign-in.** Email and password with invitations and roles (admin, editor, member, custom)
  ([users](https://kener.ing/docs/v4/user-management)). OpenID Connect with PKCE, group-to-role mapping, and automatic
  user creation off by default ([OIDC](https://kener.ing/docs/v4/oidc)).
- **Break-glass.** If local login is off and the provider is down, `KENER_FORCE_LOCAL_LOGIN=true` brings the password
  form back ([OIDC](https://kener.ing/docs/v4/oidc)).
- **Post an incident.** A form in `/manage/incidents`, or the API ([incidents](https://kener.ing/docs/v4/incidents)).
- **Monitoring.** Built in. Alert rules have a failure threshold and a success threshold, and creating an incident is
  optional per rule
  ([alerts](https://github.com/rajnandan1/kener/tree/main/src/routes/%28docs%29/docs/content/v4/alerting)).
- **Subscribers.** Email only, confirmed with a 6-digit code; there is also an RSS feed. The update an alert adds when it
  opens an incident is emailed too, so no person confirms first
  ([subscriptions](https://github.com/rajnandan1/kener/blob/main/src/routes/%28docs%29/docs/content/v4/subscriptions.md)).
- **Complaints.** SSO is the most wanted issue ([#388](https://github.com/rajnandan1/kener/issues/388), +58, still open
  although OIDC now ships); declarative config ([#341](https://github.com/rajnandan1/kener/issues/341)); errors after
  upgrading to 4.x ([#606](https://github.com/rajnandan1/kener/issues/606)).
- **Security.** 24 published advisories. Those from December 2026 include a crash that needed no account, a password reset
  link that could go to a stranger, and monitor editors reading and changing Kener's own database
  ([advisories](https://github.com/rajnandan1/kener/security/advisories)).

### 2.3 openstatus

- **Shape.** TypeScript. The full stack is a dashboard, status page, API, workers, probe, libSQL and Tinybird. A
  "lightweight" stack for the page alone runs five services: database, one-shot migration, worker, dashboard, page
  ([lightweight guide](https://www.openstatus.dev/docs/guides/self-host-status-page-only)).
- **Sign-in.** Magic link through Resend, optional GitHub or Google (same guide). Generic OIDC works, per a user report
  ([#2905](https://github.com/openstatusHQ/openstatus/issues/2905)).
- **Post an incident.** Dashboard, CLI, API, Slack or MCP ([README](https://github.com/openstatusHQ/openstatus)).
- **Model.** Two separate records. An *incident* is made by the machine when at least half of a monitor's regions fail,
  and alerts the team. A *status report* is written by a person and is what users read
  ([concept](https://www.openstatus.dev/docs/concept/status-reports-and-incidents)). Raw monitor changes are never sent
  to subscribers ([subscribers](https://www.openstatus.dev/docs/reference/subscriber)).
- **Subscribers.** Email with confirmation, RSS, Atom, JSON and Slack; webhooks, Teams included, are added by the page
  owner (same page).
- **Import.** From Statuspage, Better Stack, Instatus and Checkly, with a preview that writes nothing
  ([import](https://www.openstatus.dev/docs/guides/how-to-import-status-page)).
- **Their own advice.** Do not self-host when the page would run on the infrastructure the outage affects. If you do, use
  another provider, or at least another region and account
  ([lightweight guide](https://www.openstatus.dev/docs/guides/self-host-status-page-only)).
- **Complaints.** One long user report says self-hosting leans on named vendors: Resend for mail, Vercel for domains and
  uploads, a Redis REST service ([#2905](https://github.com/openstatusHQ/openstatus/issues/2905)). Plan limits must be
  lifted with a SQL statement against the database (lightweight guide).

### 2.4 Uptime Kuma

- **Shape.** One Node process with a local data folder; no NFS ([README](https://github.com/louislam/uptime-kuma)).
- **Sign-in.** Password with 2FA. Still open: more than one user
  ([#128](https://github.com/louislam/uptime-kuma/issues/128), +385) and OpenID
  ([#553](https://github.com/louislam/uptime-kuma/issues/553), +197).
- **Status page.** Served by the monitor's own process, with results cached for 5 minutes
  ([wiki](https://github.com/louislam/uptime-kuma/wiki/Status-Page)). So it goes down with the monitor (our inference).
- **Subscribers.** RSS; email subscription is an open request
  ([#916](https://github.com/louislam/uptime-kuma/issues/916), +75).
- **Complaints.** No official API ([#118](https://github.com/louislam/uptime-kuma/issues/118), +790, the most wanted issue
  of any project here); several incidents on one page, asked for until January 2026
  ([#579](https://github.com/louislam/uptime-kuma/issues/579)); upcoming maintenance not shown
  ([#2389](https://github.com/louislam/uptime-kuma/issues/2389), +107).
- **Security.** 22 published advisories, including RSS cache poisoning through the Host header
  ([GHSA-86ch-2247-gr56](https://github.com/louislam/uptime-kuma/security/advisories/GHSA-86ch-2247-gr56)).

### 2.5 Upptime

- **Shape.** No server. GitHub Actions runs the checks, GitHub Issues hold incidents, GitHub Pages serves the static site
  ([docs](https://upptime.js.org/docs/)).
- **Sign-in and posting.** A GitHub account; a comment on the issue is an update. Only the team can comment by default
  (same page).
- **Monitoring.** A failed check opens an issue by itself. An issue shorter than 15 minutes is deleted, so false alarms do
  not stay in the history (same page).
- **Subscribers.** Team notifications only; no public email list was found (UNCONFIRMED that none exists).
- **Complaints.** Runs are late: "every 5 minutes" was seen as slow as once an hour
  ([maintainer, 2021](https://upptime.js.org/blog/2021/01/22/github-actions-schedule-not-working/)). GitHub says scheduled
  runs can be delayed or dropped, and are disabled after 60 days without activity in a public repository
  ([GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)). Also
  workflow breakages ([#623](https://github.com/upptime/upptime/issues/623), +36) and false positives
  ([#1104](https://github.com/upptime/upptime/issues/1104)).
- **Shared fate.** Checks, incidents and page all depend on GitHub. See section 3.2.

### 2.6 cState

- **Shape.** A static site built with Hugo. No database. Incidents are content files. Hosted on any static host
  ([README](https://github.com/cstate/cstate)).
- **Sign-in and posting.** A Git commit, or a Git-based CMS such as Netlify CMS (same page).
- **Monitoring.** None out of the box; the README says so plainly.
- **Subscribers.** RSS and a read-only API; no email (same page).
- **Complaints.** Low volume. The maintainer paused feature work, then said he would resume in 2025
  ([#227](https://github.com/cstate/cstate/issues/227)).

### 2.7 Gatus

- **Shape.** A Go server and YAML configuration; results in memory (default), SQLite or PostgreSQL
  ([README](https://github.com/TwiN/gatus)).
- **Sign-in.** Basic auth or OIDC guards the page. Incident messages are "announcements" written in the YAML; no admin form
  was found (same page).
- **False alarms.** Alerts fire after 3 failures in a row and clear after 2 successes by default (same page).
- **Subscribers.** None found. Announcement notifications are an open request
  ([#1535](https://github.com/TwiN/gatus/issues/1535)).
- **Complaints.** Running in several places ([#64](https://github.com/TwiN/gatus/issues/64), +91); high availability
  ([#176](https://github.com/TwiN/gatus/issues/176)); public and private views
  ([#638](https://github.com/TwiN/gatus/issues/638)).

### 2.8 Cachet

- **State.** The rebuild was announced in August 2023
  ([discussion](https://github.com/orgs/cachethq/discussions/4342)). Its docs still call 3.x in development and not yet
  released, with an incomplete path from 2.x
  ([install](https://github.com/cachethq/docs/blob/3.x/v3.x/installation.mdx),
  [migration](https://github.com/cachethq/docs/blob/3.x/v3.x/migration-guide.mdx)).
- **Licence.** The 3.x repository carries a "Cachet license" that forbids distributing it as a standalone product
  ([LICENSE](https://github.com/cachethq/cachet/blob/3.x/LICENSE.md)). GitHub does not recognise it as a standard licence.
- **Shape.** PHP 8.4 and Laravel, a SQL database, a queue worker and a scheduler (install page).
- **Sign-in.** Password with optional 2FA; two levels, admin and user
  ([users](https://github.com/cachethq/docs/blob/3.x/v3.x/guide/users.mdx)). SSO was not found in the 3.x docs.
- **Subscribers.** Email with confirmation, RSS and a feed shaped for Slack
  ([subscribers](https://github.com/cachethq/docs/blob/3.x/v3.x/guide/subscribers.mdx)); signed webhooks set up by the team
  ([webhooks](https://github.com/cachethq/docs/blob/3.x/v3.x/guide/webhooks.mdx)).
- **Telemetry.** A usage beacon is on by default
  ([beacon](https://github.com/cachethq/docs/blob/3.x/v3.x/configuration/beacon.mdx)).
- **Their own advice.** Host it apart from your application, with its own database and dependencies
  ([introduction](https://github.com/cachethq/docs/blob/3.x/v3.x/introduction.mdx)).
- **Complaints.** Whether the project is alive ([#4326](https://github.com/cachethq/cachet/issues/4326), 57 comments;
  [#4197](https://github.com/cachethq/cachet/issues/4197)).

### 2.9 OneUptime

- **Shape.** A full observability product. At least 8 GB of memory; PostgreSQL, ClickHouse and Valkey
  ([README](https://github.com/OneUptime/oneuptime),
  [compose guide](https://oneuptime.com/docs/en/installation/docker-compose)).
- **Subscribers.** The widest set found: five channels, email and SMS among them, with confirmation and an unsubscribe link
  in every message ([subscribers](https://oneuptime.com/docs/en/status-pages/subscribers)).
- **Complaints.** SSO moved out of the free self-hosted edition, and the reporter said there was no notice
  ([#2587](https://github.com/OneUptime/oneuptime/issues/2587)). A request to self-host only the status page is open
  ([#528](https://github.com/OneUptime/oneuptime/issues/528)).
- **Security.** 92 published advisories. In one, a subscriber id alone was enough to read, change or cancel a subscription
  ([GHSA-q79m-622h-m86q](https://github.com/OneUptime/oneuptime/security/advisories/GHSA-q79m-622h-m86q)).

### 2.10 The rest

- **Statping-ng.** Go server. No commit or release since 2025-06-04. Most wanted: scheduled downtime
  ([#47](https://github.com/statping-ng/statping-ng/issues/47)).
- **Vigil.** A Rust server and a config file. Management uses a manager token; no user accounts or public subscribers were
  found ([README](https://github.com/valeriansaliou/vigil)).
- **UptimeFlare.** Runs on Cloudflare Workers with a D1 database ([README](https://github.com/lyc8503/UptimeFlare)). In
  2026 it leaked monitor settings and credentials into the page's JavaScript
  ([GHSA-36q9-v7p3-vj6v](https://github.com/lyc8503/UptimeFlare/security/advisories/GHSA-36q9-v7p3-vj6v)).
- **Checkmate.** Node app and MongoDB. The first account needs a one-time setup token
  ([README](https://github.com/bluewave-labs/Checkmate)). OIDC was its most wanted issue
  ([#1689](https://github.com/bluewave-labs/Checkmate/issues/1689), +29, closed).

---

## 3. Surviving the outage

### 3.1 Real cases

| Date | What happened | Lesson |
|---|---|---|
| 2017-02-28 | From 9:37 to 11:37 AM PST, AWS could not change service statuses because the dashboard's **admin console** depended on S3. It used Twitter and a banner ([AWS](https://aws.amazon.com/message/41926/)). | The page can be up and still wrong. The way to *write* needs independence too. |
| 2020-11-25 | AWS's posting tool used Cognito for **sign-in**, and Cognito was hit. A backup tool worked, but staff did not know it well and posts were late ([AWS](https://aws.amazon.com/message/11201/)). | Sign-in is a dependency. Rehearse the backup way to post. |
| 2021-12-07 | Network congestion stopped the AWS dashboard tooling from **failing over** to its standby region ([AWS](https://aws.amazon.com/message/12721/)). | Failover that needs the broken thing does not work. Prefer copies that are always on. |
| 2022-04 | Atlassian lost some customer contact details along with the deleted sites, so it could not reach those customers at once ([Atlassian](https://www.atlassian.com/blog/how-we-build/post-incident-review-april-2022-outage)). | Keep a copy of the subscriber list away from the product. |
| 2025-06-12 | Google's first public post came about an hour in, because its Cloud Service Health system was down in the same outage. Some customers' monitoring on Google Cloud failed too ([Google](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW)). | Page **and** monitor must live outside the thing they watch. |
| 2025-10-20 | Short.io's page stayed **all green**. Hosted Statuspage was readable but could not be edited, as it shared the failed AWS region. Alerts came at 07:18 UTC; the page was updated around 09:30 ([Short.io](https://blog.short.io/post-mortem-on-oct-20th-aws-incident/)). | A separate vendor is not a separate provider. They planned a self-hosted page elsewhere, on **another domain**. |
| 2025-10-20 | StatusGator's own pages were down for about 90 and 120 minutes: first a **crush of visitors**, with its paging service also hit, then its host's load balancer ([StatusGator](https://statusgator.com/blog/statusgator-october-20-2025-outage-postmortem/)). | Outages bring traffic peaks. Serve cached files. |
| 2025-11-18 | Cloudflare's page, hosted fully off Cloudflare, went down at the same time **by coincidence**, and made staff suspect an attack ([Cloudflare](https://blog.cloudflare.com/18-november-2025-outage/)). | One separate host is still one host. Monitor the page itself. |

### 3.2 GitHub as the only host

- 2026-08-06: a GitHub Actions failure of about 9 hours also hit GitHub Pages builds. 2026-08-26: some Pages deployments
  were delayed, because they run on Actions
  ([report](https://blog.github.com/news-insights/company-news/github-availability-report-august-2026/)).
- 2026-08-17: 7 hours 47 minutes across github.com, sign-in, Actions and APIs
  ([post](https://blog.github.com/news-insights/company-news/the-august-17-outage-and-the-work-ahead/)).
- So a page published *only* through Actions may not be updatable in such an outage. Whether already published Pages sites
  kept serving on those days is UNCONFIRMED.
- GitHub Pages has a soft limit of 100 GB a month, and 10 builds an hour unless a custom workflow is used
  ([limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)).

### 3.3 Techniques

- **Static files on an object store or CDN.** Reading needs no server of ours and no database. S3 can host a static site
  ([AWS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/WebsiteHosting.html)).
- **Safe writes without a database.** S3 supports conditional writes with `If-None-Match` and `If-Match`, so two editors
  need not silently overwrite each other
  ([AWS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)). Support in other S3-compatible
  stores is UNCONFIRMED.
- **Last-known-good.** `stale-if-error` lets a cache serve an old copy when the origin fails
  ([RFC 5861](https://www.rfc-editor.org/rfc/rfc5861.txt)). CloudFront supports it
  ([AWS](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)). On Cloudflare it is ignored
  when Always Online is on, and `s-maxage` turns off `stale-while-revalidate`
  ([Cloudflare](https://developers.cloudflare.com/cache/concepts/cache-control/)).
- **The risk of a stale copy.** It can show green during an outage. The page needs a visible "last updated" time, and the
  browser should warn when the data is old. This is our inference from the Short.io case.

---

## 4. Automatic incidents

| Product | Automatic? | False-alarm control | Person first? |
|---|---|---|---|
| Better Stack | Opt-in per page ([docs](https://betterstack.com/docs/uptime/creating-status-report-and-status-update/)) | One report per UTC day for a flapping service | No. If a person edits it, a person must resolve it |
| Checkly | Rules by tag ([docs](https://www.checklyhq.com/docs/communicate/status-pages/incidents/)) | Cool-down between incidents; can skip subscribers | No |
| PagerDuty | Optional ([docs](https://docs.pagerduty.com/incident-management/communicate/external-status-page)) | By default only P1 and P2 count as impacting | Optional approval, up to 15 reviewers |
| incident.io | Workflow step ([docs](https://docs.incident.io/status-pages/auto-publishing)) | Conditions on the workflow | Optional "Ask first": runs only after someone approves ([docs](https://docs.incident.io/workflows/confirmation)) |
| Hund | Yes, the core idea ([home](https://hund.io/)) | Several regions confirm | No step mentioned |
| openstatus | Team incident only ([concept](https://www.openstatus.dev/docs/concept/status-reports-and-incidents)) | Half of the regions must fail | **Yes**, for all public text |
| Kener | Optional per alert (2.2) | Failure and success thresholds | No |
| Upptime | Yes ([docs](https://upptime.js.org/docs/)) | Deletes issues under 15 minutes | No |

**What sources recommend**

- Atlassian says "we never recommend fully automating your status page". It names false positives, false negatives, missing
  context and flapping, and suggests a mix
  ([Atlassian](https://support.atlassian.com/statuspage/docs/know-when-to-automate-your-status-page/)).
- PagerDuty's guide wants the first public post within 5 minutes of the incident call, fully templated, then the scope
  within 5 more, then updates at least every 20 minutes for the first two hours
  ([guide](https://docs.pagerduty.com/ops-guides/incident-response-guide/external-comms)).
- openstatus and Hund argue for connecting monitoring, since manual updates are slow
  ([openstatus](https://www.openstatus.dev/docs/concept/best-practices-status-page), [Hund](https://hund.io/)).
- AWS Route 53 shows a common shape: 3 failures in a row by default, and an endpoint stays healthy while more than 18% of
  checkers say so
  ([AWS](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-failover-determining-health-of-endpoints.html)).
- No postmortem was found where a false automatic post did harm. The case against automation rests on vendor advice.

**Reading:** the two camps can meet. The monitor changes a component's colour after a confirmed failure and drafts the
incident from a template; a person publishes the text and sends the notifications. No source tests this mix.

---

## 5. Sign-in for a self-hosted admin

### 5.1 Options

- **Authenticating proxy (least code).** Cloudflare Access sits in front of the admin and passes a signed token in
  `Cf-Access-Jwt-Assertion`. The app must validate the token and follow key rotation, every 6 weeks by default
  ([Cloudflare](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)).
  Free under 50 users ([plans](https://www.cloudflare.com/plans/zero-trust-services/)). It offers a one-time PIN by email
  for teams with no provider
  ([PIN](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)). Risk: on
  2025-11-18 most new Access logins failed until 13:05 UTC, while existing sessions kept working
  ([Cloudflare](https://blog.cloudflare.com/18-november-2025-outage/)). A self-hosted alternative is
  [oauth2-proxy](https://github.com/oauth2-proxy/oauth2-proxy) (MIT, v7.15.6, 2026-11-05).
- **OIDC (one protocol, many providers).** Google, Microsoft Entra and Okta all speak it.
  - Google: key users on `sub`, never on email, and check `hd` for the company domain
    ([Google](https://developers.google.com/identity/openid-connect/openid-connect)).
  - Microsoft: use `tid` with `oid`; never authorise on `email` or `preferred_username`
    ([Microsoft](https://learn.microsoft.com/en-us/entra/identity-platform/claims-validation)).
  - Okta: an OIDC web app
    ([Okta](https://developer.okta.com/docs/guides/sign-into-web-app-redirect/node-express/main/)).
  - **GitHub is not the same.** Its user sign-in is OAuth, with PKCE advised
    ([GitHub](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)), followed by an API
    call to check organisation membership ([GitHub](https://docs.github.com/en/rest/orgs/members)). It needs its own small
    adapter.
- **SAML.** Worth it only for companies whose provider cannot do OIDC (our reading). The Node libraries have had critical
  signature bugs (5.2).
- **Passkeys.** Resistant to phishing, and need no outside service at sign-in. NIST asks services at its middle level (AAL2)
  to offer a phishing-resistant option ([SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html)). They are tied to a
  domain, so moving the admin address means registering again; the WebAuthn spec could not be fetched, so this is
  UNCONFIRMED here.
- **Email magic link.** Easy, but it fails when mail is down, and NIST says email "SHALL NOT be used for out-of-band
  authentication" ([SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html)). Fit for confirming a subscriber's
  address, weak for an admin.

### 5.2 Node libraries

Versions, dates and licences are from the [npm registry](https://registry.npmjs.org/); downloads are for 2026-12-21 to
2026-12-27 from the [npm downloads API](https://api.npmjs.org/downloads/point/last-week/openid-client). Advisory counts are
from each repository's GitHub security page. GNU lists Apache-2.0 as compatible with GPL version 3, and MIT (Expat) and ISC
as compatible with the GPL ([GNU](https://www.gnu.org/licenses/license-list.en.html)). Applying that to AGPL-3.0-or-later is
our reading, not legal advice.

| Library | Version, date | Licence | Weekly downloads | Cost to keep up |
|---|---|---|---|---|
| [openid-client](https://www.npmjs.com/package/openid-client) | 6.9.1, 2026-11-20 | MIT | 26.4 M | Low. 2 dependencies, [no published advisories](https://github.com/panva/openid-client/security/advisories) |
| [oauth4webapi](https://www.npmjs.com/package/oauth4webapi) | 3.8.9, 2026-11-20 | MIT | 28.7 M | Low. No dependencies; lower level |
| [jose](https://www.npmjs.com/package/jose) | 6.3.1, 2026-12-08 | MIT | 254 M | Low. No dependencies; can check a proxy's token |
| [iron-session](https://www.npmjs.com/package/iron-session) | 9.1.1, 2026-11-23 | MIT | 3.3 M | Low. 2 dependencies |
| [@simplewebauthn/server](https://www.npmjs.com/package/@simplewebauthn/server) | 14.2.1, 2026-12-15 | MIT | 18.3 M | Medium. 10 dependencies; [3 advisories](https://github.com/MasterKale/SimpleWebAuthn/security/advisories), none above medium |
| [better-auth](https://www.npmjs.com/package/better-auth) | 1.7.32, 2026-12-23 | MIT | 24.8 M | High. 17 dependencies; [49 advisories](https://github.com/better-auth/better-auth/security/advisories), 4 critical |
| [@auth/core](https://www.npmjs.com/package/@auth/core) | 0.41.3, 2026-07-20 | ISC | 6.8 M | Medium. Its README [points new projects to Better Auth](https://github.com/nextauthjs/next-auth) |
| [passport](https://www.npmjs.com/package/passport) | 0.7.0, 2023-11-27 | MIT | 9.8 M | No release in three years |
| [@node-saml/node-saml](https://www.npmjs.com/package/@node-saml/node-saml) | 5.2.0, 2026-10-26 | MIT | 2.5 M | High. [2 critical in July 2025](https://github.com/node-saml/node-saml/security/advisories); the sibling XML library had [3 critical](https://github.com/node-saml/xml-crypto/security/advisories) in 2024 and 2025 |
| [samlify](https://www.npmjs.com/package/samlify) | 2.15.1, 2026-10-21 | MIT | 3.7 M | High. [11 advisories](https://github.com/tngan/samlify/security/advisories), at least 6 on 2026-10-20 |
| [@boxyhq/saml-jackson](https://www.npmjs.com/package/@boxyhq/saml-jackson) | 26.2.0, 2026-03-20 | Apache-2.0 | 86 K | High. 24 dependencies |
| [arctic](https://www.npmjs.com/package/arctic), [lucia](https://www.npmjs.com/package/lucia) | 3.7.0; 3.2.2 | MIT | 1.6 M; 0.7 M | **Avoid.** npm marks both as no longer supported |

### 5.3 First admin and break-glass

- **First admin.** Checkmate uses a one-time setup token
  ([README](https://github.com/bluewave-labs/Checkmate)). openstatus creates the account and workspace at the first
  magic-link login ([guide](https://www.openstatus.dev/docs/guides/self-host-status-page-only)). On a public address, "first
  visitor wins" is a race (our inference). An allow-list of admins in the config file avoids it (our inference).
- **Break-glass.** Microsoft advises two or more emergency accounts that do not depend on federation
  ([Microsoft](https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/security-emergency-access)).
  Kener's environment switch is the simplest version seen (2.2). In the AWS event of October 2025, IAM users had sign-in
  errors, and Identity Center customers set up in that region could not sign in
  ([AWS](https://aws.amazon.com/message/101925/)).
- **A command line that writes the same files** as the admin form is also break-glass, if its keys do not come from the
  failed provider (our inference from AWS 2020 and Short.io).

---

## 6. Notifications

### 6.1 Email rules

- **RFC 8058.** One HTTPS address in `List-Unsubscribe`, plus `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, both
  covered by a DKIM signature. The address must identify the person and the list. It must work by POST, with no redirect
  and no cookies ([RFC 8058](https://www.rfc-editor.org/rfc/rfc8058.txt)). So email needs a small live endpoint; a static
  page cannot do it.
- **Gmail.** All senders: SPF or DKIM, TLS, reverse DNS, spam rate under 0.3%. Above 5,000 messages a day to Gmail: SPF,
  DKIM and DMARC, plus one-click unsubscribe for marketing and subscribed messages
  ([Google](https://support.google.com/mail/answer/81126)).
- **Yahoo.** The same shape; unsubscribe must be honoured within 2 days
  ([Yahoo](https://senders.yahooinc.com/best-practices/)).
- **Outlook.** Above 5,000 a day: SPF, DKIM and DMARC. Microsoft says it rejects messages that fail, from 2025-05-05
  ([Microsoft](https://techcommunity.microsoft.com/blog/microsoftthreatprotectionblog/strengthening-email-ecosystem-outlook%E2%80%99s-new-requirements-for-high%E2%80%90volume-senders/4399730)).
- **Confirm every address.** Yahoo advises it (same page). Amazon warns about "listbombing", where an attacker registers
  very many addresses on a web form
  ([SES](https://docs.aws.amazon.com/ses/latest/dg/reputationdashboardmessages.html)).

### 6.2 Sending limits, for 10,000 subscribers

One update is 10,000 messages. An incident with four updates is 40,000. With four updates in a day, about 1,250 Gmail
subscribers are enough to reach Gmail's 5,000 line.

| Route | Limit | For 10,000 subscribers |
|---|---|---|
| Google Workspace mailbox | 2,000 messages a day; 3,000 external recipients ([Google](https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace)) | Not possible |
| Google Workspace relay | 10,000 messages per user in 24 hours; meant for on-premise devices and applications ([Google](https://knowledge.workspace.google.com/admin/gmail/advanced/route-outgoing-smtp-relay-messages-through-google)) | One update a day at most |
| Amazon SES, new account | Sandbox: 200 a day, 1 a second, verified addresses only ([AWS](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)) | Ask for production access **before** the first incident |
| Amazon SES, production | Set per account; 50 recipients per message ([AWS](https://docs.aws.amazon.com/ses/latest/dg/quotas.html)); $0.10 per 1,000 à la carte ([price](https://aws.amazon.com/ses/pricing/)) | About $1 per update |
| Resend | 10 requests a second ([docs](https://resend.com/docs/api-reference/introduction)); 100 messages per batch ([docs](https://resend.com/docs/api-reference/emails/send-batch-emails)) | 100 batch calls |
| Postmark | 500 messages per batch call ([docs](https://postmarkapp.com/developer/user-guide/send-email-with-api/batch-emails)) | 20 batch calls |

- SES puts an account under review if its complaint rate rises well above 0.1%
  ([SES](https://docs.aws.amazon.com/ses/latest/dg/reputationdashboardmessages.html)).
- SMTP is the interface most mail providers share. [nodemailer](https://www.npmjs.com/package/nodemailer) 11.4.1
  (2026-12-27, MIT-0, no dependencies, 46.3 M weekly) covers it, but has 43
  [advisories](https://github.com/nodemailer/nodemailer/security/advisories), several from December 2026.
- Sending should be a resumable queue that records each delivery, so a restart neither repeats nor drops messages (our
  inference).

### 6.3 SMS

- **United States.** Anyone sending from a 10-digit number through an application must register (A2P 10DLC)
  ([Twilio](https://www.twilio.com/docs/messaging/compliance/a2p-10dlc)). Toll-free numbers stay restricted until verified
  ([Twilio](https://www.twilio.com/docs/messaging/compliance/toll-free/console-onboarding)).
- **United Kingdom.** Registration is needed only for protected sender names, per Twilio
  ([Twilio](https://www.twilio.com/en-us/guidelines/gb/sms)).
- **Singapore.** Unregistered sender names are marked "Likely-SCAM" ([SGNIC](https://www.sgnic.sg/smsregistry/overview)).
- **Australia.** Since 2026-07-01 sender names must be registered, or are labelled "Unverified"
  ([ACMA](https://www.acma.gov.au/sms-sender-id-register)).
- **Price.** Twilio lists $0.0083 per US message, carrier fees extra
  ([Twilio](https://www.twilio.com/en-us/sms/pricing/us)): about $83 per update for 10,000 people.
- **Meaning.** The sender registers, and the sender is the company that runs the page. A self-hosted tool can only use that
  company's own provider account (our reading).

### 6.4 Webhooks

- [Standard Webhooks](https://raw.githubusercontent.com/standard-webhooks/standard-webhooks/main/spec/standard-webhooks.md)
  signs `id.timestamp.payload` with HMAC-SHA256, or uses an asymmetric key, which it recommends when you do not control the
  security of both sides. Library [standardwebhooks](https://www.npmjs.com/package/standardwebhooks) 1.4.2 (2026-12-04, MIT,
  no dependencies).
- Receivers should reject old timestamps; Stripe's libraries allow 5 minutes ([Stripe](https://docs.stripe.com/webhooks)).
- A webhook address typed by a user is a known server-side request forgery risk
  ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)).
  openstatus lets only the page owner add webhooks (2.3).

### 6.5 Slack and Teams

- **Slack.** An incoming webhook posts to one channel, and its URL is a secret
  ([Slack](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/)). About 1 message a second, then HTTP
  429 with `Retry-After` ([Slack](https://docs.slack.dev/apis/web-api/rate-limits/)). Slack can also follow an RSS or Atom
  feed ([Slack](https://slack.com/intl/en-in/help/articles/218688467-Add-RSS-feeds-to-Slack)), which needs no app of ours and
  stores no subscriber data.
- **Teams.** Office 365 connectors are **gone**: the final switch-off was scheduled for 2026-05-18 to 2026-05-22. Webhooks
  now go through the Workflows app; the bot's name and icon cannot be changed
  ([Microsoft](https://devblogs.microsoft.com/microsoft365dev/retirement-of-office-365-connectors-within-microsoft-teams/)).
  Microsoft's docs confirm the retirement, and list 28 KB a message and 4 requests a second
  ([Microsoft](https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook)).

### 6.6 Feeds and calendar

- RSS, Atom ([RFC 4287](https://www.rfc-editor.org/rfc/rfc4287.txt)), JSON and iCalendar
  ([RFC 5545](https://datatracker.ietf.org/doc/html/rfc5545)) can all be static files. They need no personal data and work
  while the admin server is down.
- An iCalendar feed suits planned maintenance; Status.io sells one from its $149 plan ([pricing](https://status.io/pricing)).
  How often calendar apps refresh is UNCONFIRMED.
- Libraries: [feed](https://www.npmjs.com/package/feed) 6.0.0 (2026-07-05, MIT) and
  [ical-generator](https://www.npmjs.com/package/ical-generator) 11.1.5 (2026-12-17, MIT, no dependencies).

---

## 7. Privacy basics

Not legal advice. The official text is [Regulation (EU) 2016/679](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng). That
site did not serve its text to our tool, so the articles were read on [gdpr-info.eu](https://gdpr-info.eu/), an unofficial
copy.

- **Have a reason.** Consent is the natural one for a sign-up form ([Art. 6](https://gdpr-info.eu/art-6-gdpr/)). No boxes
  ticked in advance ([Recital 32](https://gdpr-info.eu/recitals/no-32/)).
- **Be able to prove it.** Keep when and how each person agreed. Leaving must be as easy as joining
  ([Art. 7](https://gdpr-info.eu/art-7-gdpr/)).
- **Collect little, and do not keep it for ever** ([Art. 5](https://gdpr-info.eu/art-5-gdpr/)). An address and the chosen
  components are enough. Delete sign-ups that were never confirmed (our reading).
- **Give a copy** in a common machine-readable format ([Art. 20](https://gdpr-info.eu/art-20-gdpr/)).
- **Delete** when consent is withdrawn and nothing else justifies keeping it ([Art. 17](https://gdpr-info.eu/art-17-gdpr/)).
- **Answer requests** within one month ([Art. 12](https://gdpr-info.eu/art-12-gdpr/)).
- **Companies that process data for you,** such as mail and SMS providers, need a contract
  ([Art. 28](https://gdpr-info.eu/art-28-gdpr/)).
- **A leak** may have to be reported within 72 hours ([Art. 33](https://gdpr-info.eu/art-33-gdpr/)).
- **"Do not contact" list.** The UK regulator is reported to prefer keeping a minimal block entry over erasing everything
  ([ICO](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/direct-marketing-guidance/respect-peoples-preferences/)).
  The page refused our tool; this rests on a search extract and is UNCONFIRMED. Whether incident notices count as marketing
  is also UNCONFIRMED.
- **For a self-hosted tool,** the company that runs the page is responsible for the data. Our project never receives it
  (our reading, consistent with [P8](../../01-principles/principles.md)).
- **Never put the list in the public files.** UptimeFlare's leak (2.10) shows how easily private settings reach the browser.

---

## 8. Accessibility and languages

From [WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/). The status-page examples are our reading.

- **1.4.1 (A):** colour is never the only signal. Every green or red mark needs a word or a shape.
- **1.4.3 and 1.4.11 (AA):** text contrast 4.5:1 (3:1 for large text); meaningful graphics 3:1. Uptime bars are graphics.
- **1.1.1 and 1.3.1 (A):** an uptime chart needs a text form.
- **3.1.1 (A) and 3.1.2 (AA):** mark the page language, and any passage in another language, such as an untranslated update.
- **3.3.8 (AA):** sign-in must not rest on a memory or puzzle test alone. Passkeys and SSO help.
- **[4.1.3 (AA)](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html):** changes that appear without a reload use
  `role="status"`; keep `alert` for what is urgent.

The European Accessibility Act has applied since 2025-06-28 to listed products and services
([AccessibleEU](https://accessible-eu-centre.ec.europa.eu/content-corner/news/eaa-comes-effect-june-2025-are-you-ready-2025-01-31_en)),
including e-commerce and banking
([Commission](https://commission.europa.eu/strategy-and-policy/policies/justice-and-fundamental-rights/disability/european-accessibility-act-eaa_en)).
Whether a status page is in scope is UNCONFIRMED.

**Languages.** Instatus offers 72 languages, right-to-left included ([Instatus](https://instatus.com/status-pages)). StatusPal
sells 2 on its $99 plan and 3 on its $299 plan ([StatusPal](https://www.statuspal.io/pricing)). Fixed words can be translated
in the tool; incident text must come from the team. Times should show the reader's zone with UTC beside it (our inference;
Vigil has an open time-zone request, [#51](https://github.com/valeriansaliou/vigil/issues/51)).

---

## Lessons

1. **Make the public page static files on a store or CDN.** StatusGator's pages fell over in the visitor rush (2025).
2. **Host it with another provider, and on another domain if possible.** A separate vendor on the same cloud still failed
   (Short.io 2025; Google 2025).
3. **Protect the way to write, not only the page.** In AWS 2017, AWS 2020 and Short.io 2025 the page could be read but not
   updated.
4. **Sign-in must have a second way in that needs no identity provider,** and it must be rehearsed (AWS 2020; Cloudflare
   Access 2025; Kener's switch).
5. **Run the monitor outside the thing it watches, and watch the page too** (Google 2025; Cloudflare 2025).
6. **Show the time of the last update, and warn when it is old.** A stale green page misleads (Short.io 2025).
7. **Keep detection and public words as two records,** as openstatus does. The monitor can be fast and people careful.
8. **By default the monitor drafts, and a person publishes and notifies.** Atlassian advises against full automation. Offer
   automatic publishing as a choice, since Better Stack, Checkly and Hund sell it.
9. **Confirm a failure before changing anything public:** several failures in a row, several successes to clear, one entry
   for a flapping service (Gatus, Route 53, Better Stack).
10. **Ship templates for the first post.** PagerDuty's target is five minutes.
11. **Support OIDC first, with a trusted proxy as the least-code choice; GitHub needs its own adapter.** SSO is a top request
    in Uptime Kuma, Kener and Checkmate. Leave SAML to a bridge: the Node libraries have had repeated critical bugs.
12. **Keep the private server small, and off the public path.** Kener, Uptime Kuma and OneUptime carry 24, 22 and 92
    published advisories.
13. **Make feeds the default and email the add-on.** RSS, Atom, JSON and iCalendar are static and need no personal data. Email
    needs a live unsubscribe endpoint, confirmed sign-up and a queue (RFC 8058; SES).
14. **Use the company's own mail and SMS accounts through plain interfaces, SMTP first,** and check the sending quota before
    the first incident. Ties to named vendors are the main point of openstatus #2905; SES starts at 200 a day.
15. **Keep every feature in the open tree, and finish migrations.** OneUptime's SSO move and Cachet's unfinished 3.x drew
    public complaints.
