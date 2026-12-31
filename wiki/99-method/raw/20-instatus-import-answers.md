---
title: Raw 20 — What an Instatus trial page answers, first part
round: status-page
date: 2026-12-31
---

# Raw 20 — What an Instatus trial page answers, first part (2026-12-31)

What a real account says to the questions of [raw 19](19-instatus-import.md), for the import from Instatus into the self-hosted
[stainlex status page](../../02-spec/f50-status-page.md). Everything marked "seen" was **seen** on 2026-12-31 on a trial page opened for this, with
GET requests only, at less than one a second. The page was minutes old: one component, and one incident that its owner made in the
dashboard: first open, later resolved with a postmortem, without components. **It was not filled yet,** so much stays **UNCONFIRMED** (§8). "Reference" is
`https://instatus.com/help/api/<name>`, "OpenAPI" is https://raw.githubusercontent.com/instatushq/openapi/main/instatus.json, both retrieved on the same day.
This page is immutable once committed; what the filled page answers goes in a new raw file.

The cleaned answers are in `packages/status-server/src/fixtures/instatus-account/`: keys, types and the order of things are real; ids, names,
addresses, texts and times are invented.

## 1. The key

| Case | Answer |
|---|---|
| A key for one page | `/v2/pages` lists that page only |
| An invented key | 401 `invalid_key` |
| A page id that does not exist | 403 `page_not_allowed`, with words about an app to connect again. Not a 404 |
| An address that does not exist | 403 `route_not_allowed`, the same as for one that is only undocumented |
| An incident or a component that does not exist | **500** `error_occurred`, "UserError: No status page for that incident". A 500 is thus not always a passing trouble |
| A range of uptime over 395 days | 400 `invalid_range` |

- **A key with the role Editor may not read subscribers, audience groups or metrics:** 403 `role_not_allowed`, "can't view subscribers" and "can't view page
  settings". The help page of the team says that a Member may do everything except billing, roles and team settings, so the import seems to need a
  key with the role Member. UNCONFIRMED: no such key was there.
- Every answer names the key in its headers: `x-instatus-key-name`, `x-instatus-key-role` (`EDITOR`) and `x-instatus-oauth-scope` (`write`). What the last one says for a key
  that can only view is UNCONFIRMED. The name is the owner's own text: headers must not be logged.

## 2. Limits of requests: there are some

No page of the reference names them, but each answer does, as `RateLimit-Policy`, `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds):

| Address | Requests |
|---|---|
| `/v2/pages`, lists of incidents, maintenances, outages and general notices, one incident, one update, `/uptime` | **100 in 5 minutes** |
| One component | 250 in 5 minutes |
| Lists of components and templates | 500 in 30 seconds |
| Subscribers, metrics, audience groups | Not seen: refused before |

- Each address counts for itself, whatever the id in it. The numbers sank by one with each request to the same address and not with others.
- A 429 was not seen, since we kept to the limits. UNCONFIRMED whether it has a `Retry-After`.

## 3. Where the documentation is wrong

- **`GET /v2/:page_id/maintenances`, the documented list, is refused with `route_not_allowed`.** `GET /v1/:page_id/maintenances`, which only the OpenAPI document has,
  answers 200.
- **An update's `duration` is in seconds:** 48 and 46 for updates 48 and 45.4 seconds apart. Raw 19 §6 said minutes. The reference's own example fits seconds too (228 for
  3 minutes 47). That of a maintenance is in minutes by the reference; not seen.
- `messageHtml` is not always in `<p>`: a text written in the dashboard was the same in both fields, without any tag. A component's `nameHtml` was in `<p>`.
- `twitter` is not in the list of pages.

## 4. Lists

- A bare array; nothing says how many there are or whether more follow. An empty list and a page after the last are `[]`.
- Page 0 is the same as page 1. `per_page=500` is taken without a word; whether it is cut to 100 is UNCONFIRMED.
- **An incident's `updates` come in no order:** three stood as second, first, third, by `started` and by `createdAt` alike, and with two more the `RESOLVED` one stood second of five. A reader has to sort them.

## 5. Shapes that differ from the reference

**A page** also has `pageType` (`PUBLIC`), `teamId`, `workspaceId`, `sendSmsNotifications`, `uptimeDaysDisplay` (`BARS`), `uptimeOutageDisplay` (`LENGTH`) and `translations`. It has
no `private`, `secureLink`, `allowList`, `subscriberConfirmationMode`, no time zone and no format of dates. An unused place for HTML is `""`, not `null`. A page whose owner chose no logo has addresses
of pictures at `instatus.com` in `logoUrl` and `faviconUrl`.

**A component** in the list:

- There is **no `group`.** There are `groupId`, `isParent`, `children` (a list) and `oldGroup`. A single component has all of them and `group` as well, `null` here.
- Also `archivedAt`, `internalStatus` beside `status`, `startDate`, `isCollapsed`, `isThirdParty` and seven more fields of third parties, `nameHtml`, `descriptionHtml`, `translations`, `createdAt`, `updatedAt`.

**An incident** has 34 fields where the reference shows 9:

- **`visibilityState`,** `PUBLISHED` on one that the public page shows. An outage has the same field in the reference.
- `impact` (`NONE` here), in the list too; `createdAt`, `updatedAt`; `createdByType` (`TEAMMEMBER`); `subscribersNotified`; ids of members, monitors and channels of Slack and Teams; `callUrl`.
- **`description`: a text that the public page and the feeds do not show.** It was empty at first and had 94 to 162 characters later, while updates were written. Who writes it is UNCONFIRMED, and
  the reference does not name it. It must not be published.
- **A published postmortem is one more update, with the status `POSTMORTEM`,** in the list and alone. The incident's own status stays `RESOLVED`. Its text was in `<p>` in `messageHtml`, and the public page
  and the feeds show it. The reference has no such status. What a draft looks like is UNCONFIRMED.
- `duration` of the incident is in whole minutes: 4 for 4 minutes 19 seconds.
- An update has `statuses` (empty here), `attachments`, `updatedAt` and `translations` as well. An update may have an empty text.
- `user` is `id`, name and address of the team member.

**Uptime** is as documented. A range that begins before the component was made is accepted: 90 days of a component of today gave 100.

## 6. The public page

| Address | Answer |
|---|---|
| `/<id>` of the incident | 200 |
| `/incident/<id>` | 302 to `/<id>` |
| `/incidents/<id>` | 302 to `/history/<id>` |
| `/<id>` that does not exist | 307 to `/` |
| `/incident/<id>` that does not exist | 302 to `/<id>`, **so only the second step tells** |
| `/history/1` | 200 |
| `/summary.json`, `/v2/summary.json`, `/v3/summary.json` | `page` only when nothing is active. `/v3` with an open incident: `activeIncidents` with `impact`, `url` in the form `/<id>`, and `lastUpdate` |
| `/components.json`, `/v2/components.json` | An object with `components`, each with `group` |
| `/history.rss`, `/history.atom` | 200, also without any entry. They name `/incident/<id>` |

The JSON and the feeds may be kept for 120 seconds by a cache (`max-age=120, s-maxage=120, stale-while-revalidate=60`), the pages not at all. An open incident without components
made the page `HASISSUES`.

## 7. The eleven questions of raw 19 §13

| # | Known now | Open |
|---|---|---|
| 1 | The field is there: `visibilityState` | Its value for a private incident, whether the list has it, what its address answers |
| 2 | `pageType`. Neither time zone nor mode of confirmation is in the list | What a private page has |
| 3 | `groupId`, `isParent`, `children`; `archivedAt` for hidden ones | A real group and a hidden component |
| 4 | `impact` is in the list | A component's `status`: then or now |
| 5 | – | All |
| 6 | The list is under `/v1` | Its fields; a cancelled and a prolonged one |
| 7 | An update with the status `POSTMORTEM` (§5) | A draft that nobody published |
| 8 | Role Editor is refused. The owner signed up two addresses of his own, one of which left; neither could be seen | All, and whether somebody who left is still listed |
| 9 | Updates have no order | The order of the lists |
| 10 | Yes, §2 | A 429 itself |
| 11 | A plain text stays plain | Lists, code, tables, links, pictures |

## 8. What was not done, and why

- **The page was not filled.** A script for it is ready and was run without writing: six components in and beside a group, one of them hidden; four past incidents (one through all four states over midnight,
  one at the same time as it, one with 40%, one private); four open ones, one of them private; a maintenance past and prolonged, one running, one to come, one ended before its time; two templates; a general notice. All are
  made with `notify: false`, and each with its undo.
- Left out of it: an outage added by itself, since nothing says whether that writes to anybody (incidents bring outages); subscribers, since each gets an email when made, and the key could not read them; metrics, for the same reason.
- **There was no key that can only view:** the one at hand says `write` of itself. So `key_view_only` was not seen, and what such a key says of itself is UNCONFIRMED.
