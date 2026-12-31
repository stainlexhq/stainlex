---
title: Raw 21 — What a filled Instatus page answers
round: status-page
date: 2026-12-31
---

# Raw 21 — What a filled Instatus page answers (2026-12-31)

The second part of [raw 20](20-instatus-import-answers.md), for the import from Instatus into the self-hosted
[stainlex status page](../../02-spec/f50-status-page.md). On 2026-12-31 the trial page was filled through the API with invented content, without a notice to anybody, and read
again by GET at one request in three seconds. Everything here was **seen** that day unless it says otherwise; what was not is **UNCONFIRMED**. This page is immutable
once committed; corrections go in a new raw file. It corrects raw 19 and raw 20 where it says so.

The answers are in `packages/status-server/src/fixtures/instatus-account/`. Ids, names, addresses and texts are invented, all times are moved by the same number of whole days, and keys, types,
order and figures are real. They take the place of the first fixtures.

## 1. Private incidents

| | `visibilityState` | In the list | One alone | `/<id>` on the page | History, feeds, public JSON |
|---|---|---|---|---|---|
| Public | `PUBLISHED` | yes | 200 | 200 | yes |
| Private (`shouldPublish: false`) | **`UNPUBLISHED`** | **yes, among the others** | 200 | 307 to `/`, as for an unknown id | no |

- **So the list gives private incidents to every key, and only this field tells.** The outages of a private incident have `UNPUBLISHED` too, and count for nothing in the uptime.
- `createdByType` was `TEAMMEMBER` for incidents made through the API too.
- **`description` is a summary that Instatus writes by itself,** a few minutes after an incident has a second update, for private ones too. Nobody sent these texts, and the page, the history and the incident's own
  page do not show them.
- `user` and every component inside an incident or a maintenance carry addresses: the member's, and `uniqueEmail`, which changes the component.

## 2. Components and groups

- **A child is not in the list by itself: it is in the `children` of its group.** The group is a row with `isParent: true`. `per_page` counts rows, not children.
- A child there has 18 fields, not 31. It has no `groupId`, `internalStatus`, `createdAt` or `uniqueEmail`. One child alone has `groupId`, and `group` as a whole object.
- The list is sorted by `order`. Instatus numbers across the page, children included (group 4, its children 5 and 6), whatever a creation asked for, and two rows may have the same number.
- A group keeps its own `status`: `OPERATIONAL` while a child had a partial outage.
- `showUptime: false`: the page shows the component with its state and without a figure. The API's `/uptime` and `/components.json` have it like any other.
- **`archived: true` was ignored when a component was made:** `archivedAt` stayed `null`, and the page showed it. What a hidden component looks like is therefore still UNCONFIRMED.

## 3. Incidents

- **Each update has `statuses`: what it says of each component,** as `id`, `status` and `customImpactPercentage`. This corrects raw 19 §6. So nothing has to be derived from outages.
- **`components[].status` is what the component is now,** not then: an incident over for a week shows today's state. `customImpactPercentage` there is `null` also where an update had 40.
- `impact` is the worst state the incident ever gave: `NONE`, `DEGRADEDPERFORMANCE`, `PARTIALOUTAGE`, `MAJOROUTAGE`.
- `updates` are in no order in some incidents and by time in others. `duration` is in seconds for an update and in minutes for an incident.
- The list runs from the latest `started` to the oldest, not by `createdAt`.
- A published postmortem is an update with the status `POSTMORTEM` (raw 20 §5).

## 4. Texts

- **What is sent as `message` is taken for HTML, not for Markdown.** `messageHtml` is what was sent, with a lone `<` escaped. `message` in the answer is Markdown made of it: stars, brackets and hashes that were only text are
  escaped there, and line breaks are gone.
- The page shows `messageHtml`. So Markdown that somebody sent stands there with its stars, and is no bold text.
- Sent HTML came back whole: `<p>`, `<strong>`, `<ul>`. A template's text is put into `<p>`, a notice's and an update's is not.
- UNCONFIRMED: what the dashboard's editor makes of tables, code blocks and pictures.

## 5. Maintenances

`/v1/:page_id/maintenances` gives everything in the list, `components` included, with the same fields as one alone.

| Field | What it is |
|---|---|
| `start`, `end`, `duration` | As planned. `duration` in minutes |
| **`resolved`** | When it was really over: half an hour after `end` for a prolonged one; **before `start` for one called off** |
| `impact` | `UNDERMAINTENANCE` |
| `recurrence`, `recurringGroupId` | `null` here. How a repeated one looks is UNCONFIRMED |
| `reminderMinutes`, `isCollapsed`, `expandAt`, `autoStart`, `autoEnd` | As documented or by name |

- There is no status for one called off: it is `COMPLETED`.
- **`INPROGRESS` in a creation was not kept:** the answer said `NOTSTARTEDYET`, with `autoStart: false`. So a maintenance whose start is past may still say `NOTSTARTEDYET`; the page calls it "Planned". One that says `INPROGRESS` was not seen.
- An update of a maintenance has no `statuses`. The first update of one that was typed in later has the time of typing, after all others: the last update by time is not always the state.
- An `INPROGRESS` update that names components makes an outage `UNDERMAINTENANCE`, whose `incident` is `null` and which names no maintenance.
- The list ran from the earliest `start` to the latest, which was also the order of making.
- **The public address of one called off answered 500.** The feeds name it, the history does not.

## 6. Templates and notices

- A template also has `label` (`null`), `origin`, `usageCount`, `lastUsedAt` and `maintenanceSettings`. Its components have `componentId`, `status`, `isCustomPercentage` and `customImpactPercentage`. The latest comes first.
- A general notice has **`isHidden`**, which the reference lacks, and `editedAt`, `notifiedAt`, `notifiedCount`.

## 7. Outages and uptime

- An outage that goes on has `to: null`. Each new state in an incident ends one outage and begins the next. Two incidents at once give outages that overlap.
- A component has one state: when a maintenance's last update said `OPERATIONAL`, the outage of an open incident on the same component ended with it.
- **`component.name` and `incident.name` are objects here,** `{ "default", "en" }`, not texts as in the reference.
- An outage does not show a percentage of its own. It is in the update's `statuses`.
- The list runs from the latest `from` to the oldest.
- Incidents before the component was made count, also without a `startDate`.

**How the figure is made.** One rule gave all 35 figures of components (7 components, 5 ranges) to the last digit, and leaving any part of it out did not:

1. Only `PUBLISHED` outages, cut to the range.
2. **In whole minutes, with the minute in which an outage ends counted too:** 23:00 to 23:40 are 41 minutes.
3. Where outages overlap, the worse one counts, once.
4. Major 1, partial 0.3, or the update's `customImpactPercentage` in its place; degraded and maintenance 0.
5. Two digits after the point, rounded.

A group is the mean of its children. The page is the mean of all components, children by themselves, and those with `showUptime: false` too.

| Two days, component down 40 min major, then 50 min partial | |
|---|---|
| Instatus | 98.06 |
| Counted to the second | 98.09 |

Over 90 days both ways gave the same digits here.

**The public page** shows the figures of 90 days, equal to `/uptime` for the same range but for the zeros at the end (`100.0%`, `99.96%`). It draws 91 bars, today's last. The bars lay on the days of UTC in the
HTML that the server sends; whether a browser moves them to its own zone is UNCONFIRMED. A bar has the colours of all states of the day, maintenance and degraded performance too, and none for a private incident. Short
outages are drawn longer than they were.

## 8. Public files

- `page.status` is fine-grained in `/v3/summary.json` and `/v2/pages` (`ONEPARTIALOUTAGE`), and `HASISSUES` in `/summary.json`.
- `/v3/summary.json` also has `recentlyResolvedIncidents` and `generalNotices`. `activeMaintenances` has planned ones too.
- `/components.json` is flat: children stand beside their group and name it as an object.
- Addresses: incidents, maintenances and notices all answer at `/<id>`; `/maintenance/<id>` leads there with a 302.

## 9. The eleven questions of raw 19 §13

| # | Answer | Still open |
|---|---|---|
| 1 | §1 | – |
| 2 | `pageType`; no time zone, no mode of confirmation | A private page: needs the trial of Private Pro |
| 3 | §2 | A hidden component; a group without components |
| 4 | §3: now. `impact` is there | – |
| 5 | §7 | – |
| 6 | §5 | A repeated one; one that says `INPROGRESS` |
| 7 | An update `POSTMORTEM` | A draft |
| 8 | Refused to the role Editor | **All of it:** the fields, who is `confirmed`, whether somebody who left is listed. Needs a key that may read subscribers |
| 9 | §2, §3, §5, §7 | The subscribers' order |
| 10 | Limits by address (raw 20 §2) | A 429 |
| 11 | §4 | Tables, code and pictures from the dashboard |
