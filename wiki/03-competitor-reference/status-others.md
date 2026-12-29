---
title: Status pages, other vendors and open source
sources:
  - https://instatus.com/status-pages
  - https://betterstack.com/docs/uptime/creating-status-report-and-status-update/
  - https://docs.incident.io/status-pages/auto-publishing
  - https://status.io/pricing
  - https://www.statuspal.io/pricing
  - https://www.sorryapp.com/pricing/
  - https://hund.io/
  - https://www.openstatus.dev/docs/concept/status-reports-and-incidents
  - https://kener.ing/docs/v4/oidc
  - https://github.com/louislam/uptime-kuma
  - https://upptime.js.org/docs/
  - https://github.com/cstate/cstate
  - https://github.com/TwiN/gatus
  - https://github.com/cachethq/docs
  - https://github.com/OneUptime/oneuptime
  - https://blog.short.io/post-mortem-on-oct-20th-aws-incident/
retrieved: 2026-12-28
---

# Status pages, other vendors and open source

Stainlex is an open-source SDK generator with an API monitor ([F48](../02-spec/f48-stainlex-monitor.md)). This page looks
at how others build status pages, and what a simple, self-hosted one for a small team should learn from them
([P11, P12](../01-principles/principles.md)). Atlassian Statuspage has its own page.

All URLs retrieved 2026-12-28. Paraphrased, not quoted. The full evidence, with a URL per claim, is in
[raw 16](../99-method/raw/16-status-page-market-research.md). Anything not checked on a first-party page is UNCONFIRMED.

## In short

- **Nobody offers the whole set.** No open-source project found combines a static public page, team sign-in with SSO,
  a feed from monitoring and email subscribers.
- **The static ones have no real admin.** cState and Upptime need a Git or GitHub account to post.
- **The friendly ones need a server to be read.** Kener, openstatus, Cachet, Uptime Kuma and OneUptime serve the public
  page from a running app.
- **Closest to our goal: Kener** as a product, and **openstatus** for its model of incidents.

## Hosted products

| Product | What it does better than Atlassian (vendor's claim) | Price a month |
|---|---|---|
| **Instatus** | Static pages on a CDN; 72 languages; imports from Statuspage (https://instatus.com/vs/statuspage) | Free; $20; $300 with SAML |
| **Better Stack** | The page updates itself from its monitors (https://betterstack.com/agent-setup/from-statuspage.md) | Free; $34 per responder |
| **incident.io** | Page tied to the incident workflow; unlimited subscribers (https://incident.io/pricing) | $19 or $25 per user |
| **Status.io** | Served from CloudFront; calendar feed (https://status.io/) | $79; $149; $349 with SSO |
| **StatusPal** | Unlimited pages on every plan (https://www.statuspal.io/pricing) | $46; $99; $299 |
| **Sorry** | One address, with private incidents for signed-in customers (https://www.sorryapp.com/) | $99 plus add-ons |
| **Hund** | Several regions confirm, then the page changes by itself (https://hund.io/) | By use, from $29 per 20 components |
| **Checkly** | Rules by tag open incidents (https://www.checklyhq.com/docs/communicate/status-pages/incidents/) | $0; $9; $30 |
| **PagerDuty** | Approval before a post goes out (https://docs.pagerduty.com/incident-management/communicate/external-status-page) | Part of its incident plans |

**Reading.** Plans mostly step up on subscribers, SSO, private pages and removing branding. All of these can be free in a
self-hosted tool ([P10](../01-principles/principles.md)).

## Open-source projects

| | Kener | openstatus | Uptime Kuma | Upptime | cState | Gatus | Cachet 3.x | OneUptime |
|---|---|---|---|---|---|---|---|---|
| Licence | MIT | AGPL-3.0 | MIT | MIT | MIT | Apache-2.0 | Own, restrictive | Apache-2.0, except `ee/` |
| Last release | 2026-12-28 | None on GitHub | 2026-12-01 | 2026-10-25 (engine) | 2026-10-15 | 2026-10-28 | Not released (2.4.1: 2023) | 2026-12-18 |
| Public page | Server | Server | Server | **Static** | **Static** | Server | Server | Server |
| Needs | Redis, SQL database | 5 services, libSQL | 1 process, local disk | GitHub only | Any static host | 1 process | PHP, SQL database, queue | 8 GB RAM, 3 data stores |
| Team sign-in | Password, roles, **OIDC** | Magic link, GitHub, Google | Password, 2FA, one user | GitHub account | Git or a Git CMS | Basic auth or OIDC, to view | Password, 2FA | Password; SSO is paid |
| Post an incident | Form, API | Form, CLI, API, Slack | Form | Comment on an issue | Edit a file | Edit YAML | Form, API | Form, API |
| Monitoring feeds page | Yes, can open incidents | Yes, but a person writes the public report | Yes | Yes, opens issues | No | Yes | Not the focus | Yes |
| Email subscribers | Yes | Yes | No | None found | No | None found | Yes | Yes, and SMS |
| Main complaint | Upgrades to 4.x | Ties to named vendors | No official API | Late runs | Little activity | No high availability | Unfinished rebuild | SSO moved to paid |

Also looked at: Vigil (alive, one shared token to manage it), UptimeFlare (Cloudflare Workers), Checkmate (Node and MongoDB),
Statping-ng (no commit since June 2025) and Statusfy (archived). Details are in
[raw 16 §2](../99-method/raw/16-status-page-market-research.md).

### Kener

- The closest match: a team member signs in, fills in a form, and subscribers get an email.
- OIDC with groups mapped to roles. If the provider is down, one environment variable brings the password form back
  (https://kener.ing/docs/v4/oidc).
- Weak points: it needs a server and Redis to show the page; an alert can go public and send email with no person involved;
  it has 24 published security advisories (https://github.com/rajnandan1/kener/security/advisories).

### openstatus

- Keeps two records apart. The monitor makes an internal incident; a person writes the public status report
  (https://www.openstatus.dev/docs/concept/status-reports-and-incidents).
- Imports from Statuspage, Better Stack, Instatus and Checkly, with a preview first
  (https://www.openstatus.dev/docs/guides/how-to-import-status-page).
- Weak points: a self-hoster needs a Resend account, and must raise plan limits with SQL
  (https://www.openstatus.dev/docs/guides/self-host-status-page-only).

### Upptime and cState

- Proof that a status page can be plain files with no server.
- Upptime puts everything on GitHub. GitHub had long Actions failures in August 2026 that also delayed Pages
  (https://blog.github.com/news-insights/company-news/github-availability-report-august-2026/).
- cState does no monitoring and has no email list (https://github.com/cstate/cstate).

## When the page itself fails

| Case | What went wrong | What to do |
|---|---|---|
| AWS 2017 (https://aws.amazon.com/message/41926/) | Page readable, but the admin console needed the failed service | Keep the way to post independent |
| AWS 2020 (https://aws.amazon.com/message/11201/) | The posting tool's sign-in was down; the backup was unfamiliar | A second way in, rehearsed |
| Google 2025 (https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW) | The status system was down too; first post after about an hour | Host page and monitor elsewhere |
| Short.io 2025 (https://blog.short.io/post-mortem-on-oct-20th-aws-incident/) | Hosted Statuspage shared the failed region; page stayed green | Check the provider, not only the vendor |
| StatusGator 2025 (https://statusgator.com/blog/statusgator-october-20-2025-outage-postmortem/) | A rush of visitors took the pages down | Serve cached files |
| Cloudflare 2025 (https://blog.cloudflare.com/18-november-2025-outage/) | Separately hosted page failed by coincidence | Monitor the page too |

## Automatic or by hand?

- **By hand, or mixed:** Atlassian never recommends full automation
  (https://support.atlassian.com/statuspage/docs/know-when-to-automate-your-status-page/). PagerDuty and incident.io can ask
  for approval. openstatus always has a person write the public text.
- **Automatic:** Hund by design; Better Stack, Checkly and Kener as a setting.
- **False alarms** are held back by several failures in a row, agreement between regions, a cool-down, or one report a day
  for a flapping service.

## Sign-in and notifications

- **Sign-in.** OIDC covers Google, Microsoft and Okta with one library, `openid-client` (MIT, no published advisories).
  GitHub needs a small adapter of its own. A proxy such as Cloudflare Access needs the least code. SAML libraries for Node
  have had repeated critical bugs.
- **Email.** One-click unsubscribe needs a live endpoint (https://www.rfc-editor.org/rfc/rfc8058.txt), so email cannot be
  fully static. A new Amazon SES account sends only 200 messages a day until approved
  (https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html).
- **Teams.** Office 365 connectors were retired in May 2026; use the Workflows app
  (https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook).
- **Feeds.** RSS, Atom, JSON and calendar files need no personal data and can be static.

## Lessons

1. **Publish static files.** StatusGator's pages went down under the rush of visitors.
2. **Use another provider, and another domain if possible.** Short.io and Google show why.
3. **Protect the way to write.** AWS (2017, 2020) and Short.io could show a page but not change it.
4. **Give admins a second way in** that needs no identity provider. Kener's switch is the simplest seen.
5. **Run the monitor elsewhere, and monitor the page.** Google and Cloudflare, both 2025.
6. **Show when the page was last updated,** and warn when that is old. Short.io's page was green and wrong.
7. **Keep the monitor's finding and the public message apart,** as openstatus does.
8. **Let the monitor draft and a person publish, by default.** Make automatic publishing a choice.
9. **Confirm failures first,** and group a flapping service into one entry, as Gatus and Better Stack do.
10. **Ship templates.** PagerDuty wants the first post within five minutes
    (https://docs.pagerduty.com/ops-guides/incident-response-guide/external-comms).
11. **OIDC first, a proxy as the least-code choice, SAML through a bridge.** SSO is a top request in Uptime Kuma, Kener and
    Checkmate.
12. **Keep the private server small and off the public path.** Kener, Uptime Kuma and OneUptime have 24, 22 and 92 published
    advisories.
13. **Feeds by default, email as an add-on.** Email brings consent, unsubscribe and a queue.
14. **Plain interfaces, the company's own accounts, SMTP first.** Named vendors are openstatus's sore point.
15. **No paid tier, and import from the start.** OneUptime's SSO move drew complaints; openstatus and Instatus already import
    from Statuspage.
