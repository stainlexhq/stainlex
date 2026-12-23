---
title: M17 monitor gaps design (v1) — run history and dashboard, alert channels, heartbeat, locations, conditions
version: 1
status: approved 2026-12-15 (decisions G-1 to G-27 ruled, §0)
milestone: M17
---

# M17 monitor gaps design

This page describes what milestone M17 of **stainlex** would deliver. Stainlex is the open-source SDK generator with
the full functionality of Stainless and native `stainless.yml` migration. M17 closes five gaps between
[F48](../../02-spec/f48-stainlex-monitor.md), `stainlex monitor`, and the hosted API monitors (Runscope/BlazeMeter,
Checkly, Datadog Synthetics, Better Stack), named by the maintainer on 2026-12-15:

1. no dashboard or run history; 2. Slack is the only alert channel, and a failed Slack post leaves no trace;
3. nothing says when the monitor itself stops; 4. one location per deploy; 5. no condition steps, and the Runscope
importer drops them without a marker in the YAML.

**Nothing on these pages is decided.** Every choice with more than one reasonable option is in §0 with its options,
a recommendation marked "Recommended (pending maintainer decision)", and what it changes. The rest of the design is
written as if the recommendations were taken, so each section can be read whole; a ruling against a recommendation
changes the sections and task briefs it names. The proposed decision-log entries D142–D146 stay "(proposed)".

The pages: this one (§0–§5: the decisions, sources, shared seams, gap 1 and gap 2);
[design 2](m17-monitor-gaps-design-2-v1.md) (§6–§14: gaps 3, 4 and 5, failure modes at target load, security,
back-compatibility, tests, risks, decisions to record); the [appendix](m17-monitor-gaps-design-appendix-v1.md) (the
canonical shapes, §A–§G). The tasks are on the [M17 plan](m17-monitor-gaps-plan-v1.md), [tasks 2](m17-monitor-gaps-plan-tasks-2-v1.md)
and [tasks 3](m17-monitor-gaps-plan-tasks-3-v1.md); the names are on [names to confirm](m17-monitor-gaps-names-to-confirm-v1.md).

The design argues from `develop` at `a67d4108`, read on 2026-12-15: `packages/monitor/src` (the ports, `MonitorRunService`,
`RunPersistenceService`, `NotificationService`, `SlackMessageService`, `CheckTransitionService`, `HtmlRunReportService`,
the step schema, `LoadedCheckBuilderService`, the Runscope mappers), `packages/monitor-runners/src` (the S3, R2, D1
and Cloud Storage stores, the D1 lease), `docs/cli/commands/monitor-*.md`, the [M13 design](m13-monitor-design-v1.md),
the [M16 design](m16-serverless-runners-design-v1.md), the [M15 Runscope fidelity page](m15-runscope-fidelity-v1.md),
and the maintainer's hands-on guide of CLI 0.1.3 (a private note; its findings are quoted where used).

---

## 0. Decisions for the maintainer

Each row: the question, the options (detail and trade-offs in the section named), the recommendation, and what it
changes. Tasks that wait on a decision say so in the plan ("Waits on G-n").

**Ruled by the maintainer on 2026-12-15: every decision G-1 to G-27 takes the recommended option**, with one change:
G-2's file is named `monitors/config.yml`. The importer's `ghost-inspector` fix stays in M17 (task 1242). D142 to
D146 are approved.

| # | Question | Options | Ruled 2026-12-15 (the recommendation unless noted) | What it changes |
|---|---|---|---|---|
| G-1 | Milestone order (§2.3) | (a) seams, then three parallel lanes (history → dashboard; alerts → heartbeat; conditions → importer), multi-location last; (b) the maintainer's list order, one lane; (c) heartbeat alone first as a quick release, then (a) | (a): multi-location needs both history and channels; the other lanes share nothing but the seams | the plan's order and estimate |
| G-2 | Where monitor-wide settings live (§3.3) | (a) a new optional `monitors/config.yml`; (b) extend `environments.yml`; (c) CLI flags and runner variables only; (d) per-check keys only | (a): channels, heartbeat and quorum are set once, not per check; `environments.yml` rejects extra keys today | a new file, schema and loader |
| G-3 | History store layout (§4.4) | (a) one immutable record per run plus one rolling summary per location; (b) append to day segments (read-modify-write); (c) per-run records only, the dashboard scans them; (d) SQLite or D1 everywhere | (a): O(1) writes per run, no shared writer, the dashboard reads one object per location | the history port and every adapter |
| G-4 | What a run record keeps (§4.4) | (a) the full redacted JSON run report; (b) a compact record per check (status, timing, the failing step's summary, deliveries); (c) compact always, plus the full report of failing runs, newest 100 per check | (c): matches Runscope's "last 100 failures in full" (BM-RET); (a) is about 1 GB a day at target load | storage size, dashboard drill-down |
| G-5 | Retention (§4.6) | (a) the runner prunes whole UTC days older than `keepDays` (default 30), once a day; (b) bucket lifecycle rules only, documented; (c) both | (a): works on every store including the file and D1; lifecycle rules stay an optional user addition | a prune step per location per day |
| G-6 | Dashboard form (§4.7) | (a) a static site written by `monitor dashboard`, and on every run when asked; (b) live pages served by `monitor serve` and `daemon`; (c) both; (d) a CLI query only | (a): works from a private bucket, Pages or a laptop; Cloud Run's `serve` is private by design (M16 §8) | a new command, an optional run flag |
| G-7 | Dashboard data (§4.7) | (a) self-contained HTML with the data inline, no fetch; (b) an HTML shell that fetches JSON | (a): opens from `file://` and from a console download, like today's HTML report | page size; no JS fetch |
| G-8 | History in GitHub Actions (§4.9) | (a) the user's object store, credentials through OIDC; (b) a git branch the workflow commits to, served by GitHub Pages; (c) `actions/cache` | (a); (b) as a documented alternative for repos that accept 288 commits a day; (c) is evicted | the CI template and guide |
| G-9 | Alert channel configuration (§5.3) | (a) named channels in `config.yml`, checks pick them with `alerts:`, `default: true` channels apply to checks without it, `slack.webhook` kept; (b) inline channel objects per check; (c) both | (a): 100 checks share one SMTP and PagerDuty set-up; no break for today's files | the check schema, the loader |
| G-10 | Email transport (§5.5) | (a) SMTP only through `nodemailer`, plain text; Workers refuse email at bundle time; (b) SMTP plus one HTTP API adapter for Workers; (c) a hand-written SMTP client; (d) provider HTTP APIs only | (a): every provider checked accepts SMTP relay (SES, SendGrid, Resend, Postmark); Workers users use the webhook channel | one dependency, one refusal |
| G-11 | PagerDuty cadence (§5.6) | (a) trigger on the change to failing, resolve on recovery, the open incident kept in state, a failed delivery retried next run; (b) trigger on every failing run | (a): (b) reaches PagerDuty's 120 calls a minute per key (PD-RATE) at 100 failing checks | a state field |
| G-12 | PagerDuty `dedup_key` (§5.6) | (a) `<prefix>/<check>`, prefix `stainlex` unless set; (b) add the location; (c) add the failure's start time | (a): the same key from every location lets PagerDuty merge them | cross-location merge |
| G-13 | Webhook signing (§5.7) | (a) Standard Webhooks v1 (HMAC-SHA256, id, timestamp); (b) GitHub's `X-Hub-Signature-256`; (c) unsigned plus a custom header | (a): replay protection and key rotation, receiver libraries exist | the webhook format |
| G-14 | Webhook events (§5.7) | (a) one event per check change (`check.failed`, `check.recovered`, `check.missedRuns`), `notify` respected; (b) one event per run | (a): receivers route per check, like PagerDuty | the event shapes |
| G-15 | Delivery failures (§5.8) | (a) recorded in the report, history and HTML; `run` exits 1 as today; `serve` keeps 200 and adds `deliveriesFailed`; one stderr line per failure; the heartbeat's fail URL is pinged; (b) as (a) but `serve` answers 500 | (a): a 500 makes Cloud Scheduler retry or mark the job failed with no detail; the stderr line reaches Cloud Logging | report, `serve` body, logs |
| G-16 | Heartbeat meaning (§6.3) | (a) ping `url` after every finished run whatever the checks did; ping `failUrl` when the monitor itself is impaired; (b) ping only when every check passed; (c) start and finish pings | (a): (b) turns the heartbeat into a second API alert and hides "monitor down" behind "API down" | heartbeat rules |
| G-17 | Heartbeat request (§6.3) | (a) `GET`; (b) `POST` with a one-line summary body | (a): accepted by healthchecks.io and Cronitor (HC-API, CR-API); Better Stack's method is UNCONFIRMED | the ping |
| G-18 | Location identity (§7.3) | (a) a new `--location <id>` flag and `STAINLEX_MONITOR_LOCATION`, default `default`; (b) reuse `--label`; (c) read it from the provider's metadata | (a): `label` is free text shown in Slack; a location must be a stable key | report field, keys |
| G-19 | Alerting across locations (§7.5) | (a) quorum plus create-only claims in the shared history store, failing open; (b) each location alerts alone, labelled, PagerDuty merges by key; (c) one primary location alerts | (a); (b) stays the behaviour when no quorum is set | claims, a new port |
| G-20 | Quorum default (§7.5) | (a) `minFailingLocations: 1` (today's behaviour) unless set; (b) a majority of the fresh locations | (a): no change for single-location users | defaults |
| G-21 | Sharing one store across providers (§7.4) | (a) the S3 adapter takes an endpoint, so Lambda, Cloud Run and the CLI reach R2 or any S3-compatible store; (b) each location keeps its own store, the dashboard merges several, no de-dup | (a) for de-dup; (b) still works for the dashboard (`--history` repeats) | one runner variable |
| G-22 | Condition syntax (§8.3) | (a) a block step: `if:` plus `steps:`; (b) an `if:` guard key on any step; (c) an expression string | (a): Runscope's condition is a block evaluated once (RS-STEPS); (b) re-evaluates per step | the step schema, loader, executor |
| G-23 | Importer markers (§8.6) | (a) a placeholder step `unconverted:` that never runs, and a check-level `unconverted:` list; (b) YAML comments only; (c) as (a) but the placeholder fails the check; (d) as (a) with the redacted source JSON inside | (a), the run marks the step `skipped` with a Warning; (c) is offered as a switch if the maintainer prefers loud | schema, loader, importer |
| G-24 | Report shape (§3.2) | (a) add `runId`, `location`, `deliveries` and condition evidence to `schemaVersion: 1`, keep `notifications` as today; (b) `schemaVersion: 2` | (a): additive, `monitor explain` and CI parsers keep working | report schema |
| G-25 | State shape (§5.6) | (a) an optional `openIncidents` list per check under `schemaVersion: 1`; (b) `schemaVersion: 2` with a migration | (a): an older CLI reading it replaces it as invalid content, today's rule, losing one recovery message once | state schema |
| G-26 | Network for spike 1200 (§1.3) | (a) read-only fetches of provider documentation, each recorded with its date, as M16's S-10; (b) none, UNCONFIRMED items stay marked | (a) | raw 14 |
| G-27 | Where the dashboard's and report's theme tokens come from (§4.11) | (a) the website's `app/assets/css/tokens.css` stays the source; stainlex keeps a generated copy, and the website's `sync-stainlex-data` check fails when the copy drifts; (b) stainlex owns the tokens and the website imports them; (c) a hand-kept copy in stainlex with a dated note | (a), ruled 2026-12-15 | where a colour change is made |

## 1. Intent and constraints

### 1.1 Intent

Make `stainlex monitor` something a team can run as its API monitoring product: see history and trends without
opening report files one by one, page the on-call through the tools they already use, learn when the monitor stops,
watch from several places without double pages, and import Runscope tests with conditions intact or visibly marked.

### 1.2 Binding constraints

- **P8** ([principles](../../01-principles/principles.md)): no account, no hosted service, no phone-home. **D135**
  (CI workflow and daemon), **D137** (state in the user's store), **D139** (serverless runners in the user's account)
  ([phase 3 log](../../06-decisions/decision-log-phase-3.md)). So: no stainlex dashboard, coordinator or heartbeat
  endpoint. Every request M17 adds goes to a host the user configured: their store, their SMTP server, their
  PagerDuty routing key, their webhook, their heartbeat URL.
- **M16 runtime neutrality:** the run path imports no `node:` module and compiles no code (M16 §5.1). New channels
  reach the network through ports; Node-only transports (SMTP) are adapters bound by core's wiring.
- **Secrets** are exactly `{{env.NAME}}`, as the Slack webhook is (M13); never in a file, bundle, report or history.
- **Back-compatibility:** today's check files, state, report JSON, Slack messages and exit codes keep working.

### 1.3 Sources

Every external fact cites a key; anything else is UNCONFIRMED and listed in appendix §G with the task that confirms
it (spike 1200, network per G-26). Retrieved 2026-12-15.

| Key | Source | Facts used |
|---|---|---|
| PD-SEND | https://docs.pagerduty.com/developer/send-alert-event | required `routing_key`, `event_action`, `payload.summary`, `payload.source`, `payload.severity`; `dedup_key` up to 255 characters; `summary` up to 1,024 |
| PD-REF | https://docs.pagerduty.com/developer/api/reference/events-v2/send-event/create-v2-event | `POST https://events.pagerduty.com/v2/enqueue` |
| PD-OVR | https://docs.pagerduty.com/developer/events-api-v2-overview | `202` accepted, `400` do not retry, `429` retry; retry `5xx` and network errors; 512 KB payload |
| PD-RATE | https://docs.pagerduty.com/developer/events-api-rate-limits | about 120 calls a minute per integration key; a `429` event is not ingested |
| SL-HOOK | https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks | `200 ok`; error bodies such as `invalid_payload`, `channel_not_found`, `no_active_hooks` |
| SL-RATE | https://docs.slack.dev/apis/web-api/rate-limits/ | about one message a second per channel; `429` with `Retry-After` |
| NM-SMTP | https://nodemailer.com/smtp | ports 587 (STARTTLS) and 465 (`secure`); `requireTLS`; `smtp://` and `smtps://` URLs |
| SES-SMTP | https://docs.aws.amazon.com/ses/latest/dg/smtp-credentials.html | SES SMTP relay, TLS required, ports 25/587/2587 and 465/2465 |
| SG-SMTP | https://www.twilio.com/docs/sendgrid/for-developers/sending-email/getting-started-smtp | SendGrid SMTP relay, user `apikey` |
| RS-SMTP | https://resend.com/docs/send-with-smtp | Resend SMTP relay |
| PM-SMTP | https://postmarkapp.com/developer/user-guide/send-email-with-smtp | Postmark SMTP relay |
| SW-SPEC | https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md | `webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64>`; signs `id.timestamp.body` with HMAC-SHA256; `whsec_` secrets |
| GH-SIG | https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries | `X-Hub-Signature-256: sha256=<hex>`, body only, no timestamp |
| HC-API | https://healthchecks.io/docs/http_api/ | `hc-ping.com/<uuid>`, `/start`, `/fail`, `/<exit status>`; `HEAD`, `GET`, `POST`; 100 kB body kept; at most 5 pings a minute |
| BS-HB | https://betterstack.com/docs/uptime/cron-and-heartbeat-monitor/ | heartbeat URL with `/fail` and `/<exit code>`; pending until the first ping |
| CR-API | https://cronitor.io/docs/telemetry-api | `?state=run\|complete\|fail`; `GET`, `POST`, `HEAD` (read through a search summary) |
| BM-RET | https://help.blazemeter.com/docs/guide/api-monitoring-api-test-results-retention.html | Runscope keeps full detail for the last 100 passes and 100 failures per test, summaries for 1,000 runs |
| BM-LOC | https://help.blazemeter.com/docs/guide/api-monitoring-global-locations.html | 19 cloud locations |
| BM-NOT | https://help.blazemeter.com/docs/guide/api-monitoring-notifications-overview.html | email, webhooks, Slack, PagerDuty, VictorOps, Teams, OpsGenie, ServiceNow and others |
| RS-STEPS | https://help.blazemeter.com/docs/guide/api-monitoring-test-steps.html | a condition runs its embedded steps only when left/comparison/right holds; no condition inside a condition |
| RS-API | https://help.blazemeter.com/apidocs/api-monitoring/steps_adding_steps.htm | `{"step_type":"condition","left_value","comparison","right_value","steps":[…]}`; Ghost Inspector is `ghost-inspector` |
| CK-SCHED | https://www.checklyhq.com/docs/concepts/scheduling/ | round-robin or parallel locations |
| CK-ALERT | https://www.checklyhq.com/docs/guides/alerting/ | alert after the last retry; escalate after N failures, Y minutes, or Z% of locations |
| CK-DATA | https://www.checklyhq.com/docs/platform/data-storage/ | raw results 7–180 days by plan; aggregates 30 days to 25 months |
| CK-CHAN | https://www.checklyhq.com/docs/communicate/alerts/channels/ | email, Slack, PagerDuty, Opsgenie, Teams, webhooks and more |
| DD-HTTP | https://docs.datadoghq.com/synthetics/api_tests/http_tests/ | alert when any assertion fails for X minutes from any n of N locations (`minFailureDuration`, `minLocationFailed`) |
| S3-COND | https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html | `If-None-Match: *` and `If-Match`; `412` when the key exists; the first of concurrent writes wins |
| R2-PUT | https://developers.cloudflare.com/r2/api/workers/workers-api-reference/ | `put(…, { onlyIf })`; returns `null` and stores nothing when the condition fails |

## 2. Shape of the milestone

### 2.1 What is added

| Gap | Added | Section |
|---|---|---|
| 1 | `IRunHistoryStore` with file, S3, R2, Cloud Storage and D1 adapters; `monitor dashboard`; `--history`, `--dashboard` | §4 |
| 2 | `IAlertChannel`; Slack, email, PagerDuty and webhook channels; `deliveries` in the report and history | §5 |
| 3 | `heartbeat:` in `config.yml`, pinged by every runner | §6 |
| 4 | `--location`, a shared history store, quorum and alert claims | §7 |
| 5 | the condition block step; importer conversion and markers; the importer audit | §8 |

### 2.2 What stays

The check format's existing keys, `use`, scripts, `matchesSchema`, the Slack card, the state file's existing fields,
the run report's existing fields, `monitor bundle`, `monitor init --target`, the five runners and their no-overlap
rules (M16 §9). The history and dashboard are opt-in: without `--history`, a run writes exactly what it writes today.

### 2.3 Order (G-1)

Seams first (run identity, the settings file, the channel port), because every lane reads them. Then three lanes
that share nothing else: **history → dashboard**, **alert channels → heartbeat**, **conditions → importer markers**.
**Multi-location last**: its quorum reads the history store and its claims gate the channels. Heartbeat sits behind
the channels only because its fail ping reports a failed delivery; it can move first under G-1(c).

## 3. Shared seams

### 3.1 Run identity

Each run gets a `runId` (a ULID-style string from `IClock` and `IRandom`, sortable by start time) and a `location`
(G-18; `default` when none is given). Both go into the run report, the history record, the HTML report's header, the
webhook and PagerDuty payloads, and the Slack card's runner line when the location is not `default`.

### 3.2 The report (G-24)

`IMonitorRunReport` keeps `schemaVersion: 1` and gains optional fields: `runId`, `location`, `deliveries` (one per
channel message, appendix §A.2), `heartbeat` (§6), and per step `condition` evidence (§8). `notifications` keeps its
meaning: the Slack routes' results, unchanged, so today's parsers and `monitor explain` keep working. `isFailing`
also counts a failed delivery on any channel, as it counts a failed Slack post today.

### 3.3 `monitors/config.yml` (G-2)

An optional file beside `environments.yml`, loaded by the same loader, validated by a JSON Schema that
`monitor schema --settings` prints (name to confirm), with `{{env.NAME}}` as the only form a secret takes. Keys:
`channels`, `heartbeat`, `history` (`keepDays`, `failureDetailKept`), `quorum` (`minFailingLocations`). Its shape is
appendix §B. Missing file: today's behaviour.

## 4. Gap 1 — run history and the dashboard

### 4.1 Problem

Today a run writes one state object (last result per check) and, on the serverless runners, an HTML report rotated
to the newest 20 (M16 §10). There is no way to answer "how often did `checkout` fail this week", "when did latency
start climbing", or "did last night's failure page anyone" without opening report files one by one, and older ones
are gone. The guide of CLI 0.1.3 found that on Cloud Run the HTML report in the bucket is the only trace of a run.

### 4.2 What the competitors do

Runscope keeps full detail for the last 100 passes and 100 failures per test and summaries for the last 1,000 runs
(BM-RET). Checkly keeps raw results 7 to 180 days by plan and aggregates 30 days to 25 months (CK-DATA). All four
show a per-check timeline of pass and fail, response-time trends and per-location results; Datadog's and Checkly's
history is per location (DD-HTTP, CK-SCHED). Better Stack's history and status pages are UNCONFIRMED (§G).

### 4.3 Options for the store layout (G-3)

| Option | Writes per run | Dashboard reads | Concurrency | Verdict |
|---|---|---|---|---|
| (a) immutable record per run + rolling summary per location | 2 objects (record, summary) | one summary per location, records only to drill in | each location is the only writer of its summary; records never collide | **Recommended (pending maintainer decision)** |
| (b) append to a day segment | 1 read + 1 rewrite of a growing object | one per day | a read-modify-write per run; at target load a 17 MB rewrite each minute late in the day | rejected in this table |
| (c) records only | 1 | 1,440 × days × locations reads | none | the dashboard cannot be rebuilt each run |
| (d) SQLite/D1 everywhere | 1 row | one query | needs a database on every runner | breaks the file and object stores of M16 |

### 4.4 The chosen layout (G-3, G-4)

- **Run record** (appendix §A.3): the run's `runId`, `location`, `label`, times, `isFailing`, the deliveries, the
  diagnostic codes, and per check: status, attempts, duration, recovered, missed runs, and for a failed check the
  failing step's index, label and one-line failure summary (redacted, at most 300 characters). No response
  excerpts. About 120 bytes a check, 12 KB a run at 100 checks.
- **Failure detail** (G-4(c)): for a failed check, its full redacted check result (steps, assertions, excerpts, as in
  `--format json`) is kept as a separate object, newest `failureDetailKept` (default 100) per check and location.
- **Summary** (appendix §A.4), one per location, rewritten each run: per check the newest 50 results (time, status,
  duration) and per UTC day for `keepDays` days the run, failure and missed-run counts and a fixed-bucket latency
  histogram (p50 and p95 read from it, approximate). About 3.5 KB a check, 350 KB at 100 checks.
- **Keys** (appendix §C): `history/runs/<location>/<yyyy-mm-dd>/<startedAt>-<runId>.json`,
  `history/failures/<location>/<check>/<startedAt>-<runId>.json`, `history/summary/<location>.json`. D1 uses three
  tables with the same content (appendix §C.2).

### 4.5 Writing it, and the existing lease

The history write happens in `RunPersistenceService` after the state write and before the HTML report, under the
same no-overlap guarantee each runner already has (the CLI's single process, the daemon's single flight, the GitHub
`concurrency` group, Lambda's reserved concurrency 1, the D1 lease, Cloud Run's one instance and generation
precondition; M16 §9). So each location is the only writer of its summary, and record keys are unique by `runId`.
The summary write carries the store's revision where it has one (GCS generation, S3 `If-Match` ETag per S3-COND, a D1
`version` column, R2 `onlyIf` per R2-PUT); a conflict raises `Monitor/HistoryConflict` (Warning) and skips only the
summary. A failed record write is `Monitor/HistoryUnwritable` (Warning): history never fails a run or blocks Slack.

### 4.6 Retention (G-5)

The first run of each UTC day per location deletes the run-record day prefixes older than `keepDays` (default 30) and
trims failure detail beyond `failureDetailKept`; D1 runs one `DELETE … WHERE startedAt < ?`. A summary never grows
past `keepDays` days. Bucket lifecycle rules are documented as an optional extra, not relied on.

### 4.7 The dashboard (G-6, G-7)

`stainlex monitor dashboard --history <store> [--history <store> …] --out <dir|store prefix>` reads the summaries
(and, per failed check, its newest failure details) and writes a static site: `index.html` (one row per check: status
by location, uptime for 24 h, 7 d and 30 d, p95, the last 50 results as a strip, the last failure) and one page per
check (daily bars over `keepDays`, latency trend, the failure list with step, assertion and excerpt, the deliveries
of each alerting run). Each page is self-contained: data inline, no fetch, no external asset, so it opens from
`file://`, from a console download of a private bucket, or from any static host the user picks (Pages, S3 website,
Cloud Storage). `monitor run`, `daemon` and `serve` take `--dashboard <prefix>` to rewrite the site after each run.

### 4.11 Look and feel: the dashboard and the run report (G-27)

Maintainer requirement, 2026-12-15: the dashboard and the per-run HTML report look like the screens of other API
monitors, in stainlex's own theme.
- **Layout from the category:** Runscope's test list and run detail, Checkly's check overview, and Better Stack's
  monitor page set the expectation: a check list with status per location, uptime for 24 h, 7 d and 30 d, a
  response-time trend and a strip of recent results; a check page with daily bars, latency percentiles and the
  failure list; a run page with each step's request, response status, timing, extracted variables and assertions
  (pass or fail, with expected and actual values).
- **stainlex's theme:** the website's design tokens (colour trio, surfaces, type, spacing, radius), light and dark
  mode following `prefers-color-scheme`, and the site's restrained register: no decorative motion, status shown by
  colour plus text so it never relies on colour alone, WCAG AA contrast.
- **Constraints kept:** pages stay self-contained (G-7): styles and fonts inline or system fallbacks, no script fetch,
  no external asset. The per-run report today (`html-run-report.constant.ts`) is plain styling with Slack's two
  colours; it moves to the same theme and layout so a report linked from Slack and the dashboard read as one product.
- **Mockups before code:** task 1217 produces static mockups (dashboard index, check page, run report; light and
  dark; desktop and narrow) for the maintainer to approve before tasks 1215 and 1218 build them.

### 4.8 Options for the dashboard (G-6)

| Option | Works on | Trade-off | Verdict |
|---|---|---|---|
| (a) static site, built on demand and optionally every run | every runner, any host, offline | stale between runs (at most one interval) | **Recommended (pending maintainer decision)** |
| (b) live pages from `serve`/`daemon` | daemon, Cloud Run | `serve` is private behind OIDC (M16 §8); Lambda and Workers have no listener | rejected in this table |
| (c) both | as (a) and (b) | two renderers to keep equal | later, additive |
| (d) CLI query only | everywhere | not a dashboard | rejected in this table |

### 4.9 GitHub Actions (G-8)

`actions/cache` is evicted, so it cannot hold history. The CI template gains commented `--history s3://…` lines and an
OIDC credentials step; the guide also describes the git-branch alternative and its cost (one commit per run).

### 4.10 Open questions

- Should the dashboard show `every-run` informational runs differently from alerting runs? Recommended: no.
- Should `monitor explain` read a run record from history by `runId`? Recommended: later, if asked.

## 5. Gap 2 — alert channels

### 5.1 Problem

Slack is the only channel. Teams route pages through PagerDuty and expect email and webhooks. The guide of CLI 0.1.3
found that on Cloud Run a failed Slack post is recorded only in `serve`'s response body, which Cloud Scheduler does not
log, so a bad webhook secret or a Slack outage leaves no trace.

### 5.2 What the competitors do

Runscope offers email, webhooks, Slack, PagerDuty, VictorOps, Teams, OpsGenie, ServiceNow and more (BM-NOT); Checkly
lists email, Slack, PagerDuty, Opsgenie, Teams, webhooks and a dozen incident tools (CK-CHAN); Checkly alerts after the
last retry fails and escalates after N failures, Y minutes or Z% of locations (CK-ALERT).

### 5.3 Configuration (G-9)

`config.yml` names channels; a check picks them by name; a channel with `default: true` applies to every check
without `alerts:`. Today's `slack: { webhook }` stays valid and is read as an inline Slack channel. Example and schema:
appendix §B.

| Option | Trade-off | Verdict |
|---|---|---|
| (a) named channels, `alerts: [names]`, defaults | one place for SMTP and routing keys; a new file | **Recommended (pending maintainer decision)** |
| (b) inline channel objects per check | no new file; SMTP settings repeated in 100 files | rejected in this table |
| (c) both | two ways to say the same thing | rejected in this table |

### 5.4 The port

`IAlertChannel` (appendix §A.1) takes one `IAlertEvent` (the run, the changes of the checks routed to it, the links)
and returns an `IDeliveryOutcome`. `NotificationService` becomes the fan-out: per channel it renders, sends with the
existing bounded retry (at most two retries, `Retry-After` up to 60 s), and records one delivery. The Slack channel
wraps today's `SlackMessageService` and `WebhookSlackNotifier` unchanged. `notify` keeps its meaning for message
channels (Slack, email, webhook); PagerDuty follows incident semantics (§5.6).

### 5.5 Email (G-10)

| Option | Covers | Trade-off | Verdict |
|---|---|---|---|
| (a) SMTP through `nodemailer`, plain text | SES, SendGrid, Resend, Postmark and any relay (SES-SMTP, SG-SMTP, RS-SMTP, PM-SMTP) | one dependency; no Workers (no raw TCP in the run path) | **Recommended (pending maintainer decision)** |
| (b) (a) plus one HTTP API adapter | adds Workers | a second transport per provider chosen | rejected in this table |
| (c) a hand-written SMTP client | same as (a) | STARTTLS, auth and encoding are easy to get wrong | rejected in this table |
| (d) HTTP APIs only | Workers | one adapter per provider | rejected in this table |

The channel takes `smtp: "{{env.NAME}}"` (an `smtp://` or `smtps://` URL with credentials, NM-SMTP), `from`, `to`
(list) and sends with `requireTLS` on port 587. The SMTP transport is an `IMailTransport` port bound by core's wiring
and the Lambda entry; the Workers bundle refuses a check routed to an email channel with
`Monitor/BundleChannelUnsupported`, as it refuses scripts. Subject: the Slack card's top line; body: the expanded
failure text in plain text, rendered from the same `IMonitorRunReport`.

### 5.6 PagerDuty (G-11, G-12, G-25)

Events API v2 (PD-REF): `routing_key` from `{{env.NAME}}`; `trigger` when a check routed to the channel changes to
failing, `resolve` when it recovers; `dedup_key` `<prefix>/<check>` (at most 255 characters, PD-SEND), prefix
`stainlex` unless set; `payload.summary` the check's one-line failure (at most 1,024), `source` the location and label,
`severity` from the channel (default `error`), `custom_details` the failing step and assertion. The state gains
`openIncidents` per check: the channel names with a delivered trigger. A trigger that was not delivered is retried on the
next failing run; a resolve that was not delivered stays open and is retried on the next passing run. `202` is
delivered; `400` is failed with no retry; `429`, `5xx` and network errors are retried (PD-OVR).

### 5.7 Signed webhook (G-13, G-14)

One JSON event per check change (`check.failed`, `check.recovered`, `check.missedRuns`) and, under `notify: every-run`,
`run.completed`; shapes in appendix §D.3. Signed per Standard Webhooks v1 (SW-SPEC) with the channel's
`secret: "{{env.NAME}}"` (`whsec_…`): `webhook-id` (the event id, stable across retries), `webhook-timestamp`,
`webhook-signature`. HMAC uses Web Crypto, so it runs on every runtime. A `2xx` is delivered.

### 5.8 Delivery failures (G-15)

Every delivery is recorded in the report's `deliveries`, the HTML report's header and a "Deliveries" section, the
history record, and the dashboard. `monitor run` exits 1 when any delivery failed (today's Slack rule, extended);
`serve` keeps `200` and adds `deliveriesFailed` to its body; `run`, `daemon` and `serve` write one stderr line per
failed delivery (an anomaly, so it reaches Cloud Logging and Lambda logs); and the heartbeat's `failUrl` is pinged
(§6). A secret reference that is unset is `Monitor/AlertSecretMissing` (Error), as `Monitor/SlackWebhookMissing` is.
