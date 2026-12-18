---
title: Raw 14 — Monitor gap provider facts (PagerDuty, Slack, R2, D1, Better Stack), from provider documentation
round: monitor
date: 2026-12-18
---

# Raw 14 — Monitor gap provider facts (2026-12-18)

Task 1200 of the M17 plan: the appendix §G items G1–G6, settled from the providers' own public documentation.
Maintainer ruling G-26 (design §0) allows read-only fetches of documentation pages, and nothing else: no console, API,
CLI or account call of any provider, no POST. Every URL below was retrieved on **2026-12-18**. Vendor text is
paraphrased, never copied. A claim the pages did not state is marked **UNCONFIRMED** with the reason. This page is
immutable once committed; corrections go in a new raw file.

One caution on the retrieval: the fetch tool summarises each page with a small model, so a figure is worth re-reading
on the live page before a template depends on it.

## Summary

| # | Item | Source key | Status |
|---|---|---|---|
| G1 | PagerDuty `event_action` spellings | PD-SEND, PD-REF | Confirmed |
| G2 | Slack error body to status code | SL-HOOK, SL-ERR | Confirmed for six bodies; others UNCONFIRMED |
| G3 | R2 create-only write | R2-WORKERS, R2-S3 | S3 API confirmed; Workers `onlyIf` wildcard UNCONFIRMED |
| G4 | D1 row and statement size | D1-LIM | Confirmed |
| G5 | Better Stack heartbeat methods | BS-HB | GET confirmed by example; POST implied; HEAD UNCONFIRMED |
| G6 | PagerDuty `severity` values | PD-SEND | Confirmed |

## Source keys

| Key | URL |
|---|---|
| PD-SEND | https://docs.pagerduty.com/developer/send-alert-event |
| PD-REF | https://docs.pagerduty.com/developer/api/reference/events-v2/send-event/create-v2-event |
| SL-HOOK | https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks |
| SL-ERR | https://docs.slack.dev/changelog/2016-05-17-changes-to-errors-for-incoming-webhooks/ |
| R2-WORKERS | https://developers.cloudflare.com/r2/api/workers/workers-api-reference/ |
| R2-S3 | https://developers.cloudflare.com/r2/api/s3/api/ |
| D1-LIM | https://developers.cloudflare.com/d1/platform/limits/ |
| BS-HB | https://betterstack.com/docs/uptime/cron-and-heartbeat-monitor/ |

## G1 — PagerDuty `event_action`

- Source PD-SEND and PD-REF (both retrieved 2026-12-18): the field accepts exactly three spellings, `trigger`,
  `acknowledge` and `resolve`. All lowercase.
- PD-REF: `routing_key` and `event_action` are required. `dedup_key` is required for `acknowledge` and `resolve`, and
  optional for `trigger`. `client` and `client_url` apply to `trigger` only.
- PD-REF: success is `202` with a body carrying `status`, `message` and `dedup_key`; `400`, `429` and `5xx` are listed.
- Status: CONFIRMED.

## G2 — Slack incoming-webhook error bodies and status codes

- SL-HOOK (2026-12-18): the page says webhooks return more specific HTTP statuses than the Web API (400, 403 and 404
  are named as examples) but does not map a body to a status itself. It lists bodies such as `action_prohibited`,
  `no_active_hooks`, `no_service`, `no_team`, `team_disabled`, `too_many_attachments`.
- SL-ERR (2026-12-18), a 2016 changelog entry that the page links to, gives this mapping:
  `invalid_payload` 400, `user_not_found` 400, `action_prohibited` 403, `channel_not_found` 404,
  `channel_is_archived` 410, `rollup_error` 500.
- UNCONFIRMED: the status of `no_active_hooks`, `no_service`, `no_team`, `team_disabled` and `too_many_attachments`.
  The changelog entry is from 2016 and does not list them. Matching on the status class, as the appendix already says,
  stays the rule.
- Status: CONFIRMED for the six bodies above; UNCONFIRMED for the rest.

## G3 — R2 create-only write

- R2-WORKERS (2026-12-18): the Workers binding `put()` takes an `onlyIf` option, either an `R2Conditional` object or a
  `Headers` object with conditional headers (all but `If-Range`). `R2Conditional` has `etagMatches`,
  `etagDoesNotMatch`, `uploadedBefore` and `uploadedAfter`. When the condition fails, `put()` returns `null` and
  stores nothing.
- UNCONFIRMED: whether the binding accepts a wildcard (`*`) etag, or `If-None-Match: *` through `Headers`, as a
  create-only form. The page does not say. None of the four `R2Conditional` fields expresses "key absent" on its own.
- R2-S3 (2026-12-18): the S3-compatible `PutObject` supports `If-Match`, `If-Modified-Since`, `If-None-Match` and
  `If-Unmodified-Since`, evaluated atomically against the committed bucket state. With several writers sending
  `If-None-Match: *` for a missing key, one wins and the rest get `412 PreconditionFailed`.
- Status: CONFIRMED for the S3 API (`If-None-Match: *`); UNCONFIRMED for the Workers `onlyIf` form. Fallback per the
  brief: the quorum refuses with `QuorumUnavailable` where create-only cannot be shown.

## G4 — D1 size limits

- D1-LIM (2026-12-18): a string, BLOB or table row is at most 2,000,000 bytes. A SQL statement is at most 100,000
  bytes. A query binds at most 100 parameters. The limits apply to each statement inside a `db.batch()`.
- Status: CONFIRMED.

## G5 — Better Stack heartbeat methods

- BS-HB (2026-12-18): the page has no list of allowed methods. Its plain `curl` examples (success, and `/fail`) are
  GET. The example that sends output with the exit code uses `curl -d`, which implies POST. HEAD is not mentioned.
- Status: GET CONFIRMED by example; POST implied; HEAD UNCONFIRMED. The "GET assumed" in appendix §G holds.

## G6 — PagerDuty `severity`

- PD-SEND (2026-12-18): `payload.severity` accepts `critical`, `error`, `warning` and `info`, lowercase.
- Status: CONFIRMED.
