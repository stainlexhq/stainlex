---
title: F50 coverage (v1) — every Atlassian Statuspage feature, SP-1 to SP-174, and where it lands
version: 1
status: draft 2026-12-28, awaiting review
---

# F50 coverage of Atlassian Statuspage

This page takes the 174 features of Atlassian Statuspage numbered in
[raw 15 §14](../../99-method/raw/15-statuspage-atlassian-research.md) and says, for each, how the **stainlex status page**
([F50](../../02-spec/f50-status-page.md)) covers it and in which release. Stainlex is an open-source SDK generator with an
API monitor. Every row appears once, in the order of the raw page. The design is
[part 1](f50-status-page-design-v1.md) and [part 2](f50-status-page-design-2-v1.md); the releases are in
[appendix 2 §J](f50-status-page-design-appendix-2-v1.md).

- **Covered** means the same job can be done, for free, whatever plan Statuspage sells it in. "Same" means as Statuspage does it.
- **Better** is filled in only where ours does something Statuspage does not, or lifts a limit.
- **Recipe** means documented steps with our API or embed and no app in the other vendor's shop.

| Release | Rows | Better in |
|---|---:|---:|
| Core | 109 | 57 |
| R2 | 9 | 5 |
| R3 | 26 | 11 |
| R4 | 15 | 6 |
| R5 | 12 | 6 |
| Not applicable | 3 | 0 |
| **Total** | **174** | **85** |

Not applicable: SP-123 (the service ended), SP-137 (no vendor staff) and SP-147 (we host nothing). In each a self-hosted page has nothing
to build.

## Pages and plans

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-1 | Public page | Core | The page is plain files; no plan, no page limit | Stays up when the team's servers and the admin are down |
| SP-2 | Private page | R5 | A gate in front of a private store draws the page for signed-in viewers | No viewer limit |
| SP-3 | Audience-specific page | R5 | The gate removes what a viewer may not see before drawing | No limit on users or groups |
| SP-4 | Several pages in one organisation | R4 | Several pages in one admin; tables already carry `pageId` | All included |
| SP-5 | Trial page | Core | `status preview` and publishing to a folder show the whole page before any address points to it | No time limit |
| SP-6 | Switch page type | R5 | A setting, with a warning about what becomes visible | No support ticket |
| SP-7 | Page deletion with a waiting period | R4 | Deleting a page waits 60 days and can be undone; owners are told |  |

## Components

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-8 | Components | Core | Same; tested with 1,100 | No limit by plan |
| SP-9 | Component description | Core | Same |  |
| SP-10 | Five component statuses | Core | Same five, same names |  |
| SP-11 | Component groups | Core | Same, one level | A group may be empty |
| SP-12 | Group description | Core | Same | In the screen too, not only the API |
| SP-13 | Component and group order | Core | Drag, or up and down buttons by keyboard | Works without a mouse |
| SP-14 | Status change without an incident | Core | On the component's screen, by API and CLI. Shown on the page and logged; webhook and Slack subscribers hear of it from R2 |  |
| SP-15 | Show only when degraded | Core | A switch per component | No feature flag; it is not ignored through the API |
| SP-16 | Third-party components | R3 | Reads any page that serves `/api/v2`, and a list of well-known vendors that ships as data | Any vendor with such a page, by address |
| SP-17 | Third-party status override | R3 | Same |  |
| SP-18 | Be listed as a third-party component | Core | Our page serves `/api/v2`, so anyone can read it by address | No request to support |
| SP-19 | Forgotten-component reminder | Core | After 3, 6, 12 and 24 hours | Then every 24 hours; Statuspage stops |

## Overall status and uptime

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-20 | Computed overall status | Core | The same rules, in the same order |  |
| SP-21 | Uptime showcase, 90 days | Core | Same 90 days |  |
| SP-22 | Uptime history page | Core | Same, at the same address |  |
| SP-23 | Weighted uptime formula | Core | The same formula, so numbers match after a move |  |
| SP-24 | Component start date | Core | Same |  |
| SP-25 | Edit historical uptime | Core | Same, by editors | The page marks a corrected day; every correction is in the log |
| SP-26 | Group uptime | Core | Same |  |
| SP-27 | Incident links on uptime bars | Core | Same, as links and as text | Works by keyboard and screen reader |
| SP-28 | Uptime through the API | Core | `GET …/uptime`, up to six months a call | Does not need the bars to be on |

## Incidents

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-29 | Incidents | Core | Same; 255 characters | No limit on open incidents |
| SP-30 | Incident lifecycle | Core | Same four states | Drafts before them, made by the monitor |
| SP-31 | Incident updates | Core | Same; 25,000 characters |  |
| SP-32 | Affected components with a new status | Core | Same | Resolving one incident does not turn green what another still holds |
| SP-33 | Edit a past update | Core | Same | The page says "edited"; the old text is kept in the log |
| SP-34 | Delete an incident | Core | Same, by API and screen | The text stays in the log |
| SP-35 | Formatted incident text | Core | Markdown instead of HTML tags. Imported tags are turned into it | Tables and lists; nothing can run |
| SP-36 | Computed incident impact | Core | The same rules |  |
| SP-37 | Impact override | Core | Same |  |
| SP-38 | Send-notifications choice per update | Core | Same, on by default, with the number of people shown | Needs no component |
| SP-39 | Notification status per update | Core | Per update: waiting, sent, refused, replaced, dropped, with counts | Counts, not one bell |
| SP-40 | Incident templates | Core | Same | Can be changed and deleted by API |
| SP-41 | Template groups | Core | A folder name on the template | In the API too |
| SP-42 | Template library | Core | Twelve templates of our own wording come with the admin | Ready to use, not text to copy |
| SP-43 | Template variables from PagerDuty | R3 | Alert fields fill a template, from any alert source | Not only PagerDuty; the monitor fills the component name in Core |
| SP-44 | Backfilled incidents | Core | Same, silent | May name components by API as well, and then counts in uptime |
| SP-45 | Postmortems | Core | Same, in Markdown |  |
| SP-46 | Postmortem drafts and revert | Core | Same |  |
| SP-47 | Postmortem notification | Core | Same, by email; not by SMS later |  |
| SP-48 | Open-incident reminders to the team | Core | Same choices | Goes on every 24 hours after the last one |
| SP-49 | Incident metadata | Core | Same, in the API |  |
| SP-50 | Incident page and short link | Core | Every incident has its own address; imported ones keep their id. No separate short-link domain | The link is on the team's own domain |
| SP-51 | Incident history page | Core | Same, by month |  |

## Scheduled maintenance

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-52 | Scheduled maintenance | Core | What, which parts, when, on one screen | Overlaps shown; three time zones at once |
| SP-53 | Maintenance lifecycle | Core | The same four states | A cancelled state; it does not complete while the checks still fail |
| SP-54 | Notify on creation | Core | Same |  |
| SP-55 | Subscriber reminder before the start | Core | One hour before, by email | R2: any set of times, such as 7 days and 1 day |
| SP-56 | Team reminder before the start | Core | Three hours before, to Slack and email | The time can be changed |
| SP-57 | Automatic start | Core | Same | If the server was down, the step is taken late and says so |
| SP-58 | Automatic completion | Core | Same, but waits while checks fail | If it never started, the team is told; Statuspage leaves it open |
| SP-59 | Components to under maintenance at the start | Core | Same |  |
| SP-60 | Components to operational at the end | Core | Same | Gives up its own claim only, so a real incident stays visible |
| SP-61 | Notify at the automatic start | Core | A switch of its own |  |
| SP-62 | Notify at the automatic end | Core | A switch of its own |  |
| SP-63 | Tweets for maintenance | R3 | The same four switches |  |
| SP-64 | Maintenance templates | Core | Same |  |
| SP-65 | Maintenance excluded from uptime | Core | Same |  |

## Subscribers and notifications

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-66 | Email subscriptions | Core | Same | No limit by plan |
| SP-67 | SMS subscriptions | R2 | Through the team's own SMS provider; Twilio first, one adapter | No limit by plan. The team registers its sender where the law asks |
| SP-68 | Webhook subscriptions | R2 | Same payload shape | Signed (Standard Webhooks) |
| SP-69 | Slack subscriptions | R2 | A Slack app the team creates from a file we give, since we host none. Slack can follow the feed from Core on | No advertisement in the message |
| SP-70 | Microsoft Teams subscriptions | R2 | A Workflows address, as Statuspage |  |
| SP-71 | RSS feed | Core | Same address | Tested with a validator |
| SP-72 | Atom feed | Core | Same address | Tested with a validator |
| SP-73 | Calendar (iCal) feed | Core | `maintenance.ics`, for any calendar app | **Atlassian has none** |
| SP-74 | Channel switches | Core | A switch for each channel that exists |  |
| SP-75 | Whole-page subscription | Core | Same |  |
| SP-76 | Component subscriptions | Core | Same, on by default | No plan needed; the import keeps people's choices |
| SP-77 | Single-incident subscription | R2 | Same |  |
| SP-78 | Late notice when an incident spreads | Core | Same |  |
| SP-79 | Email confirmation (double opt-in) | Core | A link and a button. Unconfirmed ones go after 7 days, not 90 | A mail scanner cannot confirm for someone |
| SP-80 | SMS confirmation | R2 | A code typed on the page | One way for every country |
| SP-81 | Resend confirmation | Core | To one or all, held to the abuse limits |  |
| SP-82 | One-time code to manage a subscription | Core | A link to the address instead of a code | Nothing to type |
| SP-83 | Subscription management page | Core | Same |  |
| SP-84 | Unsubscribing | Core | A link, and one click in the mail program (RFC 8058). STOP, Slack and webhook ways come with their channels |  |
| SP-85 | Sign-up protection | Core | Limits per address, IP address and page, and a hidden field. The SMS limit comes with SMS | No visitor data to a CAPTCHA company |
| SP-86 | Add one subscriber by hand | Core | Same; the person must confirm |  |
| SP-87 | Subscriber import | Core | From Statuspage by API, or a CSV | Shows a preview; never brings back someone who left |
| SP-88 | Subscriber export | Core | CSV or JSON, at once, for owners | Not sent by email |
| SP-89 | Subscriber search and filters | Core | By text, channel and state |  |
| SP-90 | Subscriber counts by type and state | Core | Same |  |
| SP-91 | Quarantine | Core | On a refusal during sending. R2 adds bounces and complaints reported later |  |
| SP-92 | Reactivate or remove in bulk | Core | Same |  |
| SP-93 | Webhook failure email | R2 | Same |  |
| SP-94 | Custom From address | Core | The only way: the team's own address and provider | Nothing ever comes from another company's domain |
| SP-95 | Custom Reply-To address | Core | Same |  |
| SP-96 | Domain record checks | Core | `status doctor` looks up SPF and DMARC; a test email shows where to read the DKIM result | One command for all checks |
| SP-97 | Email branding | Core | Logo, colours and a Markdown footer |  |
| SP-98 | Test email | Core | Same |  |
| SP-99 | Provider redundancy | R2 | A second mail provider and a second SMS provider, used when the first refuses | The team's own accounts; in Core the queue waits and tells the team |
| SP-100 | Twitter posts | R3 | Posts with the team's own X key. X charges for each post, more with a link | Off unless set up |

## Automation and integrations

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-101 | Email automation | R3 | A mailbox that feeds the alerts endpoint | Goes through the same rules, so a flapping mail makes one draft |
| SP-102 | Opsgenie | R3 | A mapping on the alerts endpoint, both ways | Ends when Opsgenie does, 2027-12-15 |
| SP-103 | PagerDuty | R3 | Signed PagerDuty webhooks onto the alerts endpoint, with rules by service | Needs no full-access key |
| SP-104 | VictorOps | R3 | A mapping on the alerts endpoint |  |
| SP-105 | xMatters | R3 | A mapping on the alerts endpoint |  |
| SP-106 | Pingdom alerts | R3 | A mapping on the alerts endpoint, by webhook or mail | Slow and partial, not only up and down |
| SP-107 | New Relic alerts | R3 | The same | The same |
| SP-108 | Pingometer | R3 | A recipe for the alerts endpoint |  |
| SP-109 | Team activity in Slack | Core | Drafts, incidents, trouble, to one channel. R3 adds filters and more channels |  |
| SP-110 | Team activity in Microsoft Teams | R2 | The same, to a Workflows address |  |
| SP-111 | Jira | R3 | A recipe: a Jira automation rule calls our API to open, link and update. No app to install | Works with any Jira |
| SP-112 | Jira Service Management portal notice | R3 | A recipe with the embed on the portal |  |
| SP-113 | Jira Service Management incident updates | R3 | The same recipe as Jira |  |
| SP-114 | Zendesk | R3 | A recipe with `summary.json` and the embed; no marketplace app |  |
| SP-115 | Intercom | R3 | The embed in the messenger; what Statuspage's does is UNCONFIRMED |  |
| SP-116 | Broken-integration email | Core | Any part that stops working tells the team: store, mail, monitor feed, alerts. Later ones join | All parts, not only linked accounts |

## System metrics

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-117 | Metrics on the page | R3 | Charts drawn as SVG in the files | No limit; the monitor's response times need no set-up |
| SP-118 | Own metric data through the API | R3 | Same |  |
| SP-119 | Metric back-fill | R3 | Same |  |
| SP-120 | Pingdom metrics | R3 | Reads Pingdom with the team's key |  |
| SP-121 | New Relic metrics | R3 | Reads New Relic with the team's key |  |
| SP-122 | Datadog metrics | R3 | Reads Datadog with the team's key |  |
| SP-123 | Librato metrics | Not applicable | The service ended on 2026-01-31 |  |
| SP-124 | Metric display settings | R3 | Same |  |
| SP-125 | Metric transforms | R3 | Same | For the monitor's metrics too |

## Team access

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-126 | Team members | Core | Same | No limit on people |
| SP-127 | Admin and user levels | Core | Owner and editor. There is no billing level because there is no bill |  |
| SP-128 | Page permissions | R4 | Roles per page |  |
| SP-129 | Role: manage incidents | R4 | A role of its own; in Core it is part of editor |  |
| SP-130 | Role: manage maintenances | R4 | A role of its own; in Core it is part of editor | Works without the incident role, unlike STATUS-567 |
| SP-131 | Role: configure page | R4 | A role of its own; in Core it is owner |  |
| SP-132 | Read-only member | Core | The reader role, also the first role of a new person |  |
| SP-133 | Team SSO | Core | Google, GitHub, Microsoft, Okta and any OpenID Connect provider. R5 adds SAML | No Guard subscription |
| SP-134 | Two-step verification for the team | R4 | Passkeys and codes for the email link. With a provider, its own second step works from Core |  |
| SP-135 | Activity log | Core | Every change, kept 400 days | Can be exported and read by API |
| SP-136 | Personal notification settings | R4 | Same; in Core alerts go to the team's shared places |  |
| SP-137 | Support access grants | Not applicable | There is no vendor staff with access. The host command that opens the admin is logged and announced |  |

## Viewer access

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-138 | Viewer SSO on private pages | R5 | OpenID Connect and SAML at the gate |  |
| SP-139 | Viewer SSO on ASP | R5 | Same, with groups from the provider | Works with a custom domain; no support ticket |
| SP-140 | IP allowlist | R5 | At the gate, in CIDR form | Together with sign-in or alone; feeds too |
| SP-141 | ASP users with a password | R5 | An email link instead of a password | No passwords to store |
| SP-142 | ASP groups | R5 | Same |  |
| SP-143 | Components and metrics per user | R5 | Same |  |
| SP-144 | Preview as a user | R5 | Same |  |
| SP-145 | ASP user import | R5 | Same CSV |  |
| SP-146 | ASP user export | R5 | Same |  |

## Look and settings

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-147 | statuspage.io subdomain | Not applicable | We host nothing. The team uses its own domain |  |
| SP-148 | Custom domain | Core | The only way; every page has one | Private and audience pages too |
| SP-149 | Free TLS certificate | Core | From the CDN or store, or the proxy in our compose file. Any certificate can be used | The team's own certificate works |
| SP-150 | Logo, cover image and favicon | Core | Same; no SVG files |  |
| SP-151 | Page headline and description | Core | Same |  |
| SP-152 | Colours | Core | The same twelve; imported | Light and dark; a pair that is hard to read is refused |
| SP-153 | Custom CSS | R4 | Same | No domain or plan needed |
| SP-154 | Custom HTML header and footer | R4 | Same, on the public host only |  |
| SP-155 | Custom JavaScript | R4 | Same, owners only, never run in the admin |  |
| SP-156 | Web fonts | R4 | Through the CSS, or a font file kept in the store | Need not call Google |
| SP-157 | Hiding the "Powered by" line | Core | A switch, for page and mail | A setting, not a trick |
| SP-158 | Page translation | R4 | Fixed words translated in the tool; a second text per incident | No outside service to pay |
| SP-159 | Phone and tablet layout | Core | Same | The admin too |
| SP-160 | Time zone | Core | Same | The reader's own zone beside it |
| SP-161 | Support and website links | Core | Same |  |
| SP-162 | Hide from search engines | Core | Same |  |
| SP-163 | Google Analytics code | R4 | Through custom HTML |  |
| SP-164 | Page analytics | R4 | Subscriber counts from the database; views from an optional counter without cookies, off by default | No personal data |

## Embedding and APIs

| # | Feature | Release | How | Better |
|---|---|---|---|---|
| SP-165 | Status embed | Core | `embed.js` |  |
| SP-166 | Status embed settings | Core | Same, as attributes on the tag |  |
| SP-167 | Maintenance in the embed | Core | Same |  |
| SP-168 | Own embed and JavaScript library | Core | `badge.svg` and the open JSON. Statuspage's own library reads a fixed address and must be replaced |  |
| SP-169 | Status API: summary and status | Core | The same files and keys |  |
| SP-170 | Status API: components | Core | The same |  |
| SP-171 | Status API: incidents | Core | The same |  |
| SP-172 | Status API: maintenances | Core | The same; cancelled appears as completed |  |
| SP-173 | Manage API | Core | The same shapes for what Core has; metrics, access and the rest join with their releases | Drafts, cancel, preview, log, export |
| SP-174 | API keys | Core | Same | Read-only keys and three scopes |
