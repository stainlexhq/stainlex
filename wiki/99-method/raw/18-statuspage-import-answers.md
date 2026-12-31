---
title: Raw 18 — What a Statuspage trial page answers
round: status-page
date: 2026-12-30
---

# Raw 18 — What a Statuspage trial page answers (2026-12-30)

What the import of the self-hosted [stainlex status page](../../02-spec/f50-status-page.md) must know of Atlassian
Statuspage and its documentation does not say. Everything below was **tried** on 2026-12-30 on a trial page opened for this,
with its own key, at less than one request a second. "Manage API" is `https://api.statuspage.io/v1`, "public API" is `/api/v2` of
the page. The [reference](https://developer.statuspage.io/) (version 1.0.0) was retrieved on the same day. What could not be
seen is **UNCONFIRMED**, with the reason. This page is immutable once committed; corrections go in a new raw file. It adds to
[raw 15](15-statuspage-atlassian-research.md) and corrects it where it says so.

The cleaned answers are in `packages/status-server/src/fixtures/statuspage-account/`: ids are invented, and there is no
name, address, key or link of an account in them. Of 105 incidents made to fill pages, three are kept.

## 1. The open questions of appendix 2 §K

| Question | Answer |
|---|---|
| Does a request for one day give that day's figures? | **Yes.** `?start=2026-12-30&end=2026-12-30` gave `range_start` and `range_end` of that day and 273 seconds of `major_outage`, exactly the time the component had been down |
| What does `indicator` say under maintenance? | **`maintenance`, a fifth value** beside `none`, `minor`, `major` and `critical`, with the text "Service Under Maintenance", on a page with several components |
| One example of each resource | In the fixtures, but for what a trial refuses (§6) |

## 2. The overall status

It follows the components only. Tried one after the other, each read again until it stood still:

| Components | `indicator` | `description` |
|---|---|---|
| A maintenance is running, every component operational | `none` | All Systems Operational |
| One under maintenance | `maintenance` | Service Under Maintenance |
| One under maintenance, an open incident of impact `none`, or `critical`, that names no component | `maintenance` | Service Under Maintenance |
| One under maintenance, one degraded | `minor` | Partially Degraded Service |
| One under maintenance, one partial outage | `minor` | Minor Service Outage |
| One under maintenance, one major outage | `major` | Partial System Outage |

- The public files are kept for 10 seconds by a cache (`max-age=10, s-maxage=10, stale-while-revalidate=20`), so a change was seen
  after 10 to 30 seconds. Raw 15 §9.1 saw `max-age=0` on another page.
- The public API of this trial page answered **without** a key. Raw 15 §9.1 has the documentation's opposite.
- "System Under Maintenance" was not seen. UNCONFIRMED when it is used.

## 3. Uptime

- A range that begins before the component's `start_date` is moved to it, and `warnings` says so. A range that **ends** before
  it is refused with 422, and so is one of more than six calendar months.
- A component without the uptime showcase is refused with 422.
- Incidents that were backfilled count for nothing in the uptime.
- `skip_related_events=true` gives `related_events: null`.
- A group's figure is the average of its components: 273 and 0 seconds gave 136.
- UNCONFIRMED: that a range over several days is the sum of its days. All downtime of the page is on one day, and the API
  cannot put any on a day in the past.

## 4. Lists

| List | Page size | First page | Seen |
|---|---|---|---|
| `components`, `component-groups`, `incident_templates`, `metrics` | `per_page` | 1; page 0 is the same as page 1 | A page after the last is `[]` |
| `incidents` | `limit`; `per_page` is ignored | 1; **page 0 is a 500** | 117 incidents: 100, 17, `[]`. `limit=500` gives 100 |
| `subscribers` | `limit` | **0** | `[]` after the last |
| `subscribers/unsubscribed` | `per_page` | 1; page 0 is the same | `[]` after the last |

- No list has a header or a field that says how many there are or whether more follow.
- **The subscriber list can take a minute in its default order:** 55 seconds, or no answer within 100, for a small `limit`. With
  `sort_field=created_at&sort_direction=asc` the same was there in 1 to 7 seconds. `per_page=2` of the unsubscribed did not
  answer within 30 seconds, `per_page=100` within 4. UNCONFIRMED how it is with a hundred subscribers and more.
- `state` is not in a subscriber. The list shows active ones only, unless `state` asks for others.
- **People who follow one incident are not in the subscriber list,** nor in its counts. They are only under
  `/incidents/<id>/subscribers`.

## 5. Shapes that differ from the reference

- **Groups are also in `components`,** with `group: true`, no `start_date`, and the worst status of their parts.
- **An incident in the list and the same one alone differ.** `started_at` is only in the list. The four `auto_transition_*` fields
  are only in the single answer. An incident with a published postmortem has the status `postmortem` in the list and `resolved`
  alone.
- **`postmortem_body` also holds a draft that nobody published.** Only `postmortem_published_at` tells the two apart; it is a time,
  not the boolean of the reference.
- **`started_at` of a backfilled incident is when it was typed in.** Its day is in `created_at`, `resolved_at` and the updates'
  `display_at`.
- A running or planned maintenance has the impact `maintenance`; an ordinary incident gets it too when the components it names are
  under maintenance.
- A cancelled maintenance is a `completed` one whose planned time may be in the future.
- `incidents/upcoming` was empty while `incidents/scheduled` had a maintenance 30 days ahead. Use neither: the list has all.
- `incident_updates[].affected_components` is `null` or a list of `code`, `name`, `old_status` and `new_status`; the name begins with that
  of the group.
- Text is given back as it was sent, HTML tags and `<script>` included, in names and updates.
- A group's `components` are ids. Whole-page subscribers have no `components` field at all.
- `component.automation_email` is an address that changes the component: a secret.
- `page.time_zone` was `UTC` where the public API said `Etc/UTC`. So the Manage API seems to give Rails' names, such as "Eastern Time
  (US & Canada)", not IANA's. UNCONFIRMED: the page's settings were left alone.
- Times have seconds in some answers and milliseconds in others.

## 6. Refusals, and what a trial does not have

| Case | Answer |
|---|---|
| A wrong key | 401 `Could not authenticate` |
| No key | 401 `Invalid authentication token.` |
| A key that has ended | UNCONFIRMED: ours has not. Taken for a wrong one |
| A read-only key | There is none ([raw 15 §10](15-statuspage-atlassian-research.md)) |
| Another page, or none | 404 |
| Users and groups of an audience page | 403 |
| A subscriber to components | 403: not on this page |
| A webhook subscriber | 422: switched off on this page |
| Too many requests | Not seen, since we kept to the limit. 420 or 429 by the reference |

- `skip_confirmation_notification` has no effect on a trial, as the reference says: subscribers came back with `false`, and unconfirmed.
- So an active, a quarantined, an SMS, a webhook, a Slack and a Teams subscriber, and the `components` of one, are UNCONFIRMED. An SMS
  subscriber needs a telephone number, which nobody may invent.
- Whether the API answers after a page was cancelled is UNCONFIRMED: the page was not to be closed.
