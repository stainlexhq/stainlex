---
title: Raw 19 — What Instatus gives to an import
round: status-page
date: 2026-12-31
---

# Raw 19 — What Instatus gives to an import (2026-12-31)

Research for an import from [Instatus](https://instatus.com) into the self-hosted
[stainlex status page](../../02-spec/f50-status-page.md), beside the one from Atlassian Statuspage
([raw 18](18-statuspage-import-answers.md)). Every address was retrieved on **2026-12-31**, and is paraphrased. **No account was made
and no request had a key.** "Tried" means a request without a key, on that day, to Instatus's own page `https://instat.us`. What no
first-hand source says is **UNCONFIRMED**. This page is immutable once committed; corrections go in a new raw file.

Three kinds of source, the strongest first:

- **[D]** the API reference, `https://instatus.com/help/api/<name>`, and the help pages, `https://instatus.com/help/<name>`. The
  reference shows example answers, with few descriptions of fields.
- **[O]** Instatus's own OpenAPI document, https://raw.githubusercontent.com/instatushq/openapi/main/instatus.json (version 2.0.0). It
  names more fields than [D], and older versions of some addresses.
- **[T]** the published code of others that read this API: openstatus
  (https://github.com/openstatusHQ/openstatus, `packages/importers/src/providers/instatus`), Airbyte
  (https://github.com/airbytehq/airbyte, `airbyte-integrations/connectors/source-instatus/manifest.yaml`) and PostHog
  (https://github.com/PostHog/posthog, `products/warehouse_sources/sources/instatus/instatus.py`). It says what they expect, which proves nothing.

---

## 1. The key

| Question | Answer | Source |
|---|---|---|
| Host | `https://api.instatus.com`, JSON | [D] `api` |
| Header | `Authorization: Bearer <key>` | [D] `api` |
| Where it is made | Dashboard, **Developer**, **New key** (https://dashboard.instatus.com/developer). It is shown once | [D] `api` |
| How it looks | New keys start with `inst_sk_`. Keys from before the key settings go on working; how those look is not said | [D] `api` |
| Who can make one | A team key or a personal one. Owners decide whether members may make team keys, whether there are personal ones, and how long any may last | [D] `api` |
| What it may do | A role (Member, Editor, or a custom one on Business), never Owner; "Can view and change" or "Can only view"; all projects or chosen ones | [D] `api` |
| How long it lasts | Up to 90 days on Starter, a year on Pro, any time on Business and Enterprise | [D] `api` |
| Addresses it works from | May be limited, on Business | [D] `api` |
| Plans with the API | All four: "API access" is among what every plan has | https://instatus.com/pricing.md |
| Whether a Member may read subscribers | UNCONFIRMED. A role that may not gets `role_not_allowed` | [D] `api` |

**Refusals** ([D] `api`), as `{"error": {"code", "message"}}`: 401 `invalid_key`, `key_expired`, `key_revoked`, `key_owner_left`; 403
`key_view_only`, `role_not_allowed`, `ip_not_allowed`, `page_not_allowed`, `account_action_not_allowed` (a key cannot make or remove a
page), and **`route_not_allowed`: the address is not part of the documented API.** So only addresses of [D] are safe to call.

## 2. Limits and lists

- **No limit of requests is documented**, neither in [D], nor in [O], nor in all help pages together
  (https://instatus.com/help/llms-full.txt). UNCONFIRMED whether there is one. Airbyte waits as `Retry-After` says after a
  429 [T].
- Every list has `page`, from 1, and `per_page`, 50 unless said and 100 at most ([D], each list). The answer is a bare array. [D] mentions no total
  and no "more follow". PostHog reads until an empty page, and says why: a short one may not be the last [T]. The order of every list is
  UNCONFIRMED.
- The versions are mixed. Documented for reading: `/v2/pages`, `/v2/:page/components`, `/v2/:page/uptime`, `/v1/:page/incidents`,
  `/v2/:page/maintenances`, `/v1/:page/maintenances/:id`, `/v1/:page/templates`, `/v1/:page/generic-notices`, `/v2/:page/subscribers`,
  `/v1/:page/metrics`, `/v1/:page/outages`, `/v1/:page/audience-groups`. [O] has `/v1` lists of components, maintenances and subscribers
  too, which [D] no longer has.

## 3. Pages and settings

`GET /v2/pages` is the only way to read settings; no documented address reads one page. Fields in the example of [D] `status-pages`:

`id`, `subdomain`, `name`, `logoUrl`, `faviconUrl`, `websiteUrl`, `customDomain`, `publicEmail`, `twitter`, `status`, `subscribeBySms`,
`language`, `useLargeHeader`, `brandColor`, `okColor`, `disruptedColor`, `degradedColor`, `downColor`, `noticeColor`, `unknownColor`,
`googleAnalytics`, `smsService`, `htmlInMeta`, `htmlAboveHeader`, `htmlBelowHeader`, `htmlAboveFooter`, `htmlBelowFooter`,
`htmlBelowSummary`, `launchDate`, `cssGlobal`, `onboarded`, `createdAt`, `updatedAt`.

- Most can be `null`. A colour is `#111` in one place of the example and `rgba(51, 177, 126, 1)` in the other.
- **Only in the answer to a change (`PUT /v2/:page_id`), not in the list:** `private`, `useAllowList`, `allowList`,
  `subscriberConfirmationMode`, `dateFormat`, `dateFormatShort`, `timeFormat`, `translations`, `disableDarkMode`, `color`. UNCONFIRMED
  whether the list has them too. An import never sends a `PUT`.
- **Whether a page is private is therefore not documented for reading.** `secureLink` is in the list for a private page with secure links on
  ([D] `private-pages`); other private pages need not have it.
- In no source: the time zone, a headline, a description, whether search engines may list it, the dark logo, the picture for social media, the
  eighth place for HTML (under the sign-in form). The dashboard has all of them ([D] `status-page/customize`). There the time zone is said to
  be used in emails, while the page itself shows each reader's own.
- Plans: a custom domain and several languages need Pro ([D] `status-page/custom-domain`, `status-page/multi-language`); private pages need
  Private Pro or Business ([D] `status-page/private-page`). Custom CSS and HTML are on all plans (https://instatus.com/pricing.md).

## 4. Components and groups

`GET /v2/:page_id/components` ([D] `components`): `id`, `name`, `description`, `status`, `uniqueEmail`, `showUptime`, `order`, `group`.
[O] adds `groupId`, `archivedAt`, `startDate`, `isThirdParty`, `createdAt`, `updatedAt`, `nameHtml`, `descriptionHtml`, `translations`.

- `status` is one of `OPERATIONAL`, `UNDERMAINTENANCE`, `DEGRADEDPERFORMANCE`, `PARTIALOUTAGE`, `MAJOROUTAGE` ([D] `api`).
- **A group is itself a component.** [D] `components` makes one a child with `grouped: true` and the id of its group.
- **What `group` holds is not clear.** Every example of [D] has `null`. [O] calls it a component with `isParent: true`; openstatus expects an id [T];
  Airbyte an object with an id [T]; the public file has an object with `id`, `name` and `description` (tried, §10). A reader has to take an id and an
  object. UNCONFIRMED how a group without components is told from a component.
- "Hide from the status page" shows a component only while it is not operational ([D] `status-page/components`): what Statuspage calls
  `only_show_if_degraded`. [O] has `archivedAt`; UNCONFIRMED whether the list has it, and whether it lists hidden ones.
- `uniqueEmail` is an address that changes the component: a secret.
- A third-party component follows another company ([D] `status-page/third-party-components`).
- At most 50 components and groups on Starter, 1,000 on the others (https://instatus.com/pricing.md).

## 5. Uptime and outages

- **Uptime for each day is not given.** `GET /v2/:page_id/uptime?start=&end=` gives one percentage per component and group for a range of at most 395
  days, and no seconds ([D] `components`).
- **What it is made of is given.** `GET /v1/:page_id/outages` lists every outage: `id`, `from`, `to`, `status`, `visibilityState`, `createdAt`,
  `updatedAt`, `component` (`id`, `name`), `incident` (`id`, `name`, `createdByType`, `status`) or `null` ([D] `outages`). So days can be worked out to the
  second, in any time zone.
- Only published outages count ([D] `components`). Of `visibilityState` only `PUBLISHED` is documented. UNCONFIRMED: the other values, and that
  `to` is `null` while an outage goes on.
- The formula ([D] `status-page/uptime-colors`): a major outage counts whole, a partial one 30%, degraded performance and maintenance
  nothing; 90 days unless changed. **The same weights as Statuspage's and ours.**
- One exception: an incident may give a component `customImpactPercentage`, such as 40 ([D] `incidents`). An outage does not show it.
  UNCONFIRMED: that it takes the place of the 30%.

## 6. Incidents and maintenances

**Incidents**, `GET /v1/:page_id/incidents` ([D] `incidents`): `id`, `name`, `started`, `status`, `resolved`, `updates`, `components`, `user`.

- `status`: `INVESTIGATING`, `IDENTIFIED`, `MONITORING`, `RESOLVED`.
- An update: `id`, `message`, `messageHtml`, `status`, `notify`, `started`, `ended`, `duration` (minutes), `createdAt`. **It says nothing of
  components.** The order of updates is UNCONFIRMED (the example has the oldest first).
- A component of an incident: `id`, `name`, `status`, `showUptime`, `site`, and at times `customImpactPercentage`. UNCONFIRMED whether `status` is what the
  incident says or what the component is now: a resolved example has `PARTIALOUTAGE`, a newly made one `OPERATIONAL`.
- `impact` is in the answer to an incident made from a template, and in `summary.json`, with the names of the component statuses. The list's
  example does not have it.
- `user` is the team member who wrote it, with name and address: nobody else's business.
- `createdAt` and `updatedAt` of the incident are not in the list's example.

**Private incidents.** The dashboard can keep an incident between the team ("Private"), and the API can make one with `shouldPublish: false`
([D] `incident-response/incidents`, `incidents`). **No documented field of an answer tells such an incident from a public one, nor is it said
whether the list has them.** UNCONFIRMED, and the most dangerous gap: an import could publish what was kept private.

**Maintenances**, `GET /v2/:page_id/maintenances` ([D] `maintenances`): `id`, `name`, `status`, `start`, `duration` (minutes), `notifyStart`,
`notifyEnd`, `notifyEarly`, `notifyMinutes`, `autoStart`, `autoEnd`, `updates`.

- `status`: `NOTSTARTEDYET`, `INPROGRESS`, `COMPLETED`. There is none for a cancelled one.
- **The list's example has no `components`;** a single maintenance (`/v1/…/:id`) has. The end is in the answer to a new one (`end`), not in
  either of these: it is `start` and `duration`.
- A maintenance can repeat, and can be shown folded up ([D] `incident-response/maintenance`). No answer documents either.

**Postmortems** are written on a resolved incident, dated after its last update, shown on its page ([D]
`incident-response/incidents`). **The API reference has no word of them.** UNCONFIRMED whether one stands among the
updates, and with which status.

## 7. How texts are written

`message` and `messageHtml` stand side by side; the second is the first as HTML, with characters escaped ([D] `templates`: `We&#39;re`). [D] `generic-notices` says of
`message` that HTML is supported. UNCONFIRMED whether it takes Markdown. Code blocks are named for postmortems only.

**Languages.** Names, messages and descriptions can have `translations`, by field and language code ([D] `incidents`, `components`).

## 8. Templates, notices, metrics, groups of readers

- **Templates**, `/v1/:page_id/templates` ([D] `templates`): `id`, `type` (`INCIDENT`, `MAINTENANCE`), `name`, `message`, `messageHtml`, `status` (of
  either kind), `notify`, `components` (each with `componentId` and `status`), `deletedAt`, `translations`. `name` is the title of what it makes
  [O]; the dashboard also has a name that only the team sees ([D] `incident-response/templates`), which no answer has.
- **General notices**, `/v1/:page_id/generic-notices` ([D] `generic-notices`): announcements that stay until somebody takes them away. `id`, `name`,
  `message`, `messageHtml`, `notify`, `isCollapsed`, `createdAt`, `updatedAt`. One can be hidden in the dashboard; no field says so.
- **Metrics**, `/v1/:page_id/metrics` ([D] `metrics`): `id`, `name` (a text, or an object with `default`), `active`, `order`, `suffix`, and
  **`data`, the points themselves**. How far back they go is UNCONFIRMED.
- **Audience groups** hold team members and components ([D] `audience-groups`), with names and addresses.

## 9. Subscribers

`GET /v2/:page_id/subscribers` ([D] `subscribers`), with `search` and `status`:

| `status` | Who |
|---|---|
| `confirmed` | Confirmed, and told |
| `unconfirmed` | Approved, and not confirmed yet |
| `unapproved` | Waits for approval by Instatus, such as an imported list |

Fields: `id`, `email`, `phone`, `webhook`, `webhookEmail`, `confirmed`, `approved`, `all`, `components`.

- `all` is the whole page. `components` are ids in [O], objects with an `id` in [T].
- A telephone number may lack its country: `5417543010` in the example.
- **Slack, Teams, Discord and Google Chat** can be subscribers ([D] `status-page/subscribers`). The answer to a new subscriber has `slack`,
  `slackTeam`, `discord`, `discordTeam`, `microsoftTeamsWebhook`, `googleChatWebhook`, `googleChatSpace`. The list's example does not, so
  whether it has these rows and fields is UNCONFIRMED. Airbyte expected them of the older `/v1` list [T].
- **`confirmed` is no proof that somebody said yes.** A page can add people "immediately" (`subscriberConfirmationMode` of `WELCOME` or
  `NONE`, on Pro, after a review by Instatus), a call can (`autoConfirm`), and a CSV can be taken without asking when the team says that they
  agreed ([D] `status-pages`, `subscribers`, `status-page/notifications/email`). No field says which way somebody came.
- **When somebody came is not in the documented list.** `createdAt` is in the answer to a new subscriber.
- **Who has left is given nowhere:** no list, no status, no export. Nor is an address that refuses email; the answer to a new subscriber
  has a number `failedAttempts`.
- Following a single incident is possible (https://instatus.com/changes). No documented address lists such people.

**The export.** "Export all as CSV" above the list, for all or for one channel ([D] `status-page/subscribers`). Its columns are UNCONFIRMED; the columns for an import are
Name, Email, Phone and Components. Notices have a CSV too, and templates an export (https://instatus.com/changes). There
is **no export of incidents, uptime or a whole page** in any help page.

## 10. What a page gives in public

| Address | What came (tried on `instat.us`) |
|---|---|
| `/summary.json`, `/v2/summary.json`, `/v3/summary.json` | `page` with `name`, `url`, `status` (`UP`, `HASISSUES`, `UNDERMAINTENANCE`), and what is active; [D] `public-data` |
| `/components.json`, `/v2/components.json` | All components: `id`, `name`, `description`, `status`, `group` as an object |
| `/history.rss`, `/history.atom` | Incidents and maintenances with updates and components. 404 when switched off ([D] `status-page/notifications/rss`) |
| `/incidents.json` | 404 |

**The address of an incident is `/<id>`** (tried: 200). `/incident/<id>` and `/maintenance/<id>`, which the feeds name, lead there with a 302;
`/incidents/<id>` leads to `/history/<id>`. An id that does not exist leads to the front page with a 307. The history is at `/history/1`, `/history/2`.

A page without a domain of its own is at `<subdomain>.instatus.com`.

## 11. Ids

The ids seen are 25 to 27 lower-case letters and digits, and begin with `c`. They look like cuids, whose next eight
characters are the time they were made: that fits the `createdAt` beside four ids of the reference to the millisecond, and misses with the fifth,
an id of the subscribers' example that looks made up. **Nothing documents this, so nothing should be built on it.** Our own ids, and Statuspage's, have 12 characters.

## 12. Who else imports from Instatus

| Tool | What it brings | What it says it leaves |
|---|---|---|
| [openstatus](https://www.openstatus.dev/guides/migrate-from-instatus) | Page, groups, components, incidents with updates, maintenances, email subscribers with `confirmed` and components | Other channels, monitors. It has no uptime, templates, notices or images, and does not speak of private incidents |
| [StatusPage.me](https://statuspage.me/docs/status%20pages/import-instatus) | Components, incidents, maintenances, monitors | Subscribers are not named |
| [RealUptime](https://realuptime.io/migrate/instatus) | Components and groups from the public page; the email CSV, everybody asked again | Look and incident history |
| Sentivel (https://www.sentivel.com/guides/migrate-from-statuspage) | By a search result only: groups, incidents, confirmed email subscribers | UNCONFIRMED: the page did not open |

None of those that could be read brings uptime over.

## 13. What only a real account can answer

1. Does the list have private incidents, and which field tells? What does the public address of a private one answer?
2. Does the list of pages say that one is private, unpublished, in which time zone, and with which `subscriberConfirmationMode`?
3. `group`: an id or an object? Are hidden components and empty groups listed, and with which fields?
4. The `status` of an incident's component: then or now? Is `impact` there?
5. An outage that goes on, one of a private incident, two at once, one with a percentage of its own; does the sum of days give the figure of
   `/uptime`?
6. Does the list of maintenances have `components`? How do a cancelled, a repeated and a prolonged one look?
7. Where is a postmortem?
8. Which rows and fields has a subscriber by Slack, Teams, Discord, Google Chat and webhook? Is there a `createdAt`?
9. The order of each list, and what happens to a page of a list when somebody leaves meanwhile.
10. Is there a limit of requests, and how does it answer?
11. What do lists, code, tables, links and images look like in `messageHtml`?
