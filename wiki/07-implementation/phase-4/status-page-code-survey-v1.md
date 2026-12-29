---
title: Status page code survey (v1) — what the monitor gives a status page, and what is missing
version: 1
status: draft 2026-12-28
---

# Status page code survey

This page reads **stainlex**, the open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration, for one question: what a self-hosted status page can reuse from the monitor
([F48](../../02-spec/f48-stainlex-monitor.md)), and what is missing. It records facts and designs nothing.

It was read on 2026-12-28 at `cf9f5e0d0`. Line numbers are of that commit. Paths are shortened: **`M/`** is
`packages/monitor/src/`, **`R/`** is `packages/monitor-runners/src/`, **`C/`** is `apps/cli/src/`, and **`T/`** is
`packages/monitor/templates/`. A bare `:12` means the file named just before it. "Measured" means the repo's own
services were run on made-up data (§2.3). "Derived" means arithmetic from cited values. Anything not confirmed is
marked UNCONFIRMED.

## 1. How a check runs, and its state

### 1.1 One run

| Step | Fact | Where |
|---|---|---|
| Order | load, read state, select, run checks, transitions, quorum, alerts, state, history, dashboard, report, heartbeat | `M/services/monitor-run.service.ts:114-228`, `M/services/run-persistence.service.ts:82-121` |
| Concurrency | at most 4 checks at once in a run; each worker takes the next check | `M/constants/monitor-defaults.constant.ts:17`, `M/services/monitor-run.service.ts:371-386` |
| Limits | a step times out after 30 s by default; a check may take 10 min | `M/constants/monitor-defaults.constant.ts:2,11` |
| Retries | `retries` 0 to 3, 1 s apart, from step 1; any passing attempt passes the check | `M/schemas/monitor-check-file.schema.ts:62`, `M/services/check-run.service.ts:109-113` |
| Status | `passed`, `failed` or `skipped`; nothing between (no "degraded") | `M/enums/monitor-check-status.enum.ts:4-11` |
| Skipped | the check could not run, such as an unset `{{env.NAME}}`; it counts as failing | `M/services/check-run.service.ts:90-104`, `M/services/check-transition.service.ts:17` |
| Shortest schedule | one minute | `M/schemas/monitor-check-file.schema.ts:13-15` |

A slow answer fails a check only through an assertion, so a slow component and a dead one look the same in history.

### 1.2 State and transitions

- State is one document: per check `lastRunAt`, `lastStatus`, `consecutiveFailures`, `failingSince`,
  `scheduleIntervalMs`, and optionally `openIncidents` and `lastClaimSeq` (`M/interfaces/i-monitor-check-state.ts:7-34`).
- **Failing.** There is no "failed" transition. `ICheckTransition` holds a recovery and missed runs only
  (`M/interfaces/i-check-transition.ts:5-22`). A new failure is worked out again in each channel, for example
  `M/services/webhook.alert-channel.ts:97-104`.
- **Recovered.** Passed now, with `consecutiveFailures` above 0 before. The transition carries `failedRuns` and
  `failingSince` (`M/services/check-transition.service.ts:186-193`).
- **`failingSince` is lost on recovery.** The next state sets it to `null`
  (`M/services/check-transition.service.ts:237-239`), and the run record keeps only `recovered: true`
  (`M/interfaces/i-run-history-check.ts:18`).
- **Missed runs.** Counted when the gap passes two intervals (`M/services/check-transition.service.ts:204-206`,
  `M/constants/monitor-defaults.constant.ts:68`). They are seen only when the check runs again.
- **Flapping.** Nothing detects it: "flap" occurs nowhere in the monitor's source. One failed run is a failure and
  one pass is a recovery. `retries` and the quorum are the only dampers.

### 1.3 Several locations

- A quorum applies only when `quorum.minFailingLocations` is above 1 and notifications are on
  (`M/services/quorum.service.ts:96-101`). It needs a shared `--history` (`:241-244`).
- The tally gives `failing`, `passing` or `unknown` from results younger than two intervals
  (`M/services/quorum.service.ts:132-157`, `:313`).
- A change is claimed with a create-only write, alternating `open` and `resolve`
  (`M/enums/alert-claim-kind.enum.ts:4-13`). This is the nearest thing to an incident log. Only the newest 10 claims per
  check are kept in a file or object store (`M/constants/quorum.constant.ts:11`), and R2 cannot claim at all
  (`R/services/r2.run-history-store.ts:42-45`).
- It fails open: after 10 s, or when the store fails, each location alerts alone (`M/constants/quorum.constant.ts:17`,
  `M/services/quorum.service.ts:54-58`).
- **The dashboard ignores the verdict.** One location failing its newest run makes the check failing
  (`M/services/dashboard-model.service.ts:223`). A skipped newest run does not: that line tests `failed` only.

### 1.4 Ports in play

| Port | Role | Adapters |
|---|---|---|
| `IMonitorStateStore` (`M/ports/monitor-state-store.port.ts:16`) | read and replace the state, with a revision | file, S3, Cloud Storage, D1 |
| `IRunHistoryStore` (`M/ports/run-history-store.port.ts:17`) | records, failure details, summaries, prune | file, S3, Cloud Storage, R2, D1 |
| `IAlertClaimStore` (`M/ports/alert-claim-store.port.ts:14`) | quorum claims | the same classes; R2 answers `unavailable` |
| `IRunReportStore` (`M/ports/run-report-store.port.ts:7`) | writes a whole HTML page; prunes | file, S3, Cloud Storage, R2 |
| `IAlertChannel` (`M/ports/alert-channel.port.ts:15`) | plans events, makes one send | Slack, email, PagerDuty, webhook |
| `IMailTransport` (`M/ports/mail-transport.port.ts:11`) | one email | nodemailer; a refusing one on Workers |
| `IRunLease` (`M/ports/run-lease.port.ts:8`) | one run at a time | D1, and one that always grants (its comment also names a Cloud Storage one; none exists) |

`IRunHistoryStore` can list and read summaries, and a check's newest failure details. **It has no method that reads run
records back** (`M/ports/run-history-store.port.ts:17-85`), so a rebuild from raw records has no port today.

## 2. Run history

### 2.1 What is stored

| Object | Key | Content | Written |
|---|---|---|---|
| Run record | `history/runs/<location>/<day>/<startedAt>-<runId>.json` (`M/services/run-history-key.function.ts:31-34`) | run facts, deliveries, and per check status, attempts, duration, failing step, summary of at most 300 characters (`M/interfaces/i-run-history-record.ts:13-36`, `M/constants/run-history.constant.ts:24`) | every run, once |
| Failure detail | `history/failures/<location>/<check>/…` (`M/services/run-history-key.function.ts:63-66`) | the full redacted result, with response excerpts | per failed check |
| Summary | `history/summary/<location>.json` (`M/services/run-history-key.function.ts:83-85`) | per check: newest 50 results, one entry per UTC day, last failure, newest 10 deliveries, claim (`M/interfaces/i-run-history-check-summary.ts:10-32`) | replaced every run |

A day entry is `date`, `runs`, `failures`, `missedRuns` and 16 latency counts (`M/interfaces/i-run-history-day.ts:4-18`).

- **Where.** `--history` takes a folder, `s3://` or `gs://` (`R/services/routing.run-history-store.ts:49-60`). A Worker
  uses an R2 binding or D1, never both (`R/services/cloudflare-workers.handler-factory.ts:148-172`).
- **The CLI cannot read a Worker's R2 or D1 bindings** ([M17 proof §4](../phase-3/m17-monitor-gaps-proof-v1.md), item 11).
- **Opt-in.** With no `--history`, nothing is kept (`M/services/run-persistence.service.ts:139-143`). The Docker image
  sets only `--state` (`docker/monitor/Dockerfile:106`).
- **Retention.** `history.keepDays`, 1 to 400, default 30, governs **both** the summary's days and the raw records
  (`M/schemas/monitor-settings.schema.ts:89`, `M/constants/run-history.constant.ts:18`,
  `M/services/run-history.service.ts:181-188,223-228`). The first run of each UTC day prunes (`:171-196`).
- **History fails open.** A record that is not written also skips the summary, so that run is lost to uptime with only
  a Warning (`M/services/run-history.service.ts:141-146`).

### 2.2 Can it give 90 days of uptime per component?

**Per check, yes, with `keepDays: 90` set in advance.** The daily rollup exists: `foldDay`
(`M/services/run-history-summary.service.ts:155-183`). Raising `keepDays` later brings back no pruned day.

What it does not give:

1. **A 90-day figure.** The dashboard measures 1, 7 and 30 days (`M/constants/dashboard.constant.ts:7-11`).
2. **Downtime in minutes.** Uptime is passed runs over runs (`M/services/dashboard-model.service.ts:307-316`). No start
   or end of an outage is stored in the summary. At one run a minute the newest 50 results cover 50 minutes.
3. **Skipped runs by name.** They are only what is left over from the counts
   (`M/services/dashboard-model.service.ts:58-60`). They count as downtime, so a missing secret in the monitor would show
   publicly as an outage.
4. **"No data".** A missed run is left out of uptime (`M/interfaces/i-dashboard-uptime.ts:2-5`). If the monitor stops,
   uptime stays at its last value. The dashboard has no clock, so it shows when it was updated but never says that is
   too long ago (`M/services/dashboard-model.service.ts:57`).
5. **Components.** Nothing groups checks. Uptime merges locations by adding runs
   (`M/services/dashboard-model.service.ts:225`), not by "down when enough locations fail".
6. **Exclusions or other time zones.** Maintenance cannot be taken out of a day, and days are cut by UTC
   (`M/services/run-history-summary.service.ts:112`).

### 2.3 Size and cost: 100 checks, every minute, 90 days, one location

**Method (measured, 2026-12-28, Node 24.22.2).** 1,440 records of 100 passing checks were folded with
`RunHistorySummaryService`, the day was repeated over the kept days, and `toRunHistoryText`, `DashboardModelService` and
`HtmlDashboardService` were run on the result. Names were 16 characters, with a file and a schedule and no description.
Nothing failed, so real sizes are larger.

| Measure | 30 days | 90 days | 400 days |
|---|---|---|---|
| Summary as stored in a file or bucket | 1.92 MB | **4.43 MB** | 17.4 MB |
| Summary as compact JSON (D1) | 0.76 MB, 9 chunks | 1.48 MB, 17 chunks | 5.20 MB, 58 chunks |
| Parse, fold and write back as text | 9 ms | 20 ms | 99 ms |
| Dashboard site: 101 pages | 7.9 MB | 8.3 MB | 10.4 MB |
| The dashboard's index page alone | 401 KB | 401 KB | 401 KB |

- One run record is 28 KB. M17 estimated 12 KB a record and 350 KB a summary at 30 days
  ([design §4.4](../phase-3/m17-monitor-gaps-design-v1.md)); the summary is about 5.5 times that. Indented JSON
  (`M/services/run-history-text.function.ts:165`) is most of it: about 417 bytes per check and day, against 120 compact.
- **Derived:** 129,600 raw records, 3.6 GB, which no page reads; the summary moves 6.4 GB a day each way.
- **D1 rows (derived)** from the schema's own "2 + 2 x chunks" (history comment in `T/cloudflare-monitor-d1-schema.sql`)
  plus 3 for state and lease: 39 a run, about 56,000 a day, under the 100,000 free. At 400 days it is 121 a run, about
  174,000 a day, over it. Whether D1 also bills index writes is UNCONFIRMED here.
- **Write requests in 30 days (derived).** History only: record, summary, report and one list, 172,800. With
  `--dashboard`: 101 more a run, 4.54 million.

| Cost a month (derived) | History only | With `--dashboard` every run | Price source |
|---|---|---|---|
| R2 | inside the free 1 million Class A and 10 GB | about $16 | [raw 12](../../99-method/raw/12-serverless-runner-facts.md) G9 |
| Cloud Storage requests | about $0.90 | about $23 | raw 12 G22 |
| S3 requests | UNCONFIRMED | UNCONFIRMED | raw 12 G22 (the PUT price was not read) |

Three locations triple the records and summaries (10.9 GB). Storage prices for S3 and Cloud Storage are not in our raw
notes. **Money is not the problem; the size of the object rewritten each minute is.**

**The rollup that is missing:** a small per-check, per-day record, kept apart from the raw records' retention, that
names passed, failed and skipped runs and missing time; and a log of outages with a start and an end.

## 3. The M17 dashboard

### 3.1 How it is made

- `DashboardModelService.readModel` merges every location's summary (`M/services/dashboard-model.service.ts:72-108`).
  `HtmlDashboardService.render` makes an index and one page per check (`M/services/html-dashboard.service.ts:65-80`).
  `MonitorDashboardService` writes each page through `IRunReportStore` (`M/services/monitor-dashboard.service.ts:58-90`).
- Pages are static: inline CSS and data, no script, no fetch, the same bytes for the same history
  (`M/services/html-dashboard.service.ts:47-49`).
- `monitor dashboard` builds it once; `--dashboard` rebuilds it each run (`M/services/run-persistence.service.ts:192-206`).
- **Defect found by reading: `s3://` does not work for `--dashboard` on the CLI.** `RoutingRunReportStore` sends only
  `gs://` to a bucket and every other path to disk (`R/services/routing.run-report-store.ts:43-45`), yet the GitHub
  workflow template suggests `--dashboard s3://…` (`T/github-monitor-workflow.yml:69`). It would write a local folder.
  The Lambda runner binds the S3 store directly and is not affected (`R/services/aws-lambda.handler-factory.ts:100`).

### 3.2 What can be reused

| Piece | Reuse | Note |
|---|---|---|
| `DashboardModelService`, `HtmlDashboardService`, `MonitorDashboardService` and the model's types | exported (`M/run-history.exports.ts:59-75`) | the model is private data; see §3.3 |
| `RunHistorySummaryService`, the history types, `parseRunHistorySummaryText` | exported (`M/run-history.exports.ts:7-57`) | the read side a page needs |
| Escaping, `HtmlMarkupService` (`M/services/html-markup.service.ts:20`) | **not exported** | |
| Bars and strips, `HtmlDashboardChartService` (`M/services/html-dashboard-chart.service.ts:43,87`) | **not exported** | typed on dashboard locations |
| Theme tokens, light and dark (`M/constants/monitor-theme-tokens.constant.ts`) | **not exported** | generated from the website's CSS (`tools/generate-monitor-theme.mjs:1-13`) |
| `IRunReportStore`, for publishing pages | the port exists | the bucket adapters fix `text/html` (`R/services/s3.run-report-store.ts:27`, `R/services/r2.run-report-store.ts:34`, `R/services/gcs.run-report-store.ts:34`) and set no cache header, so JSON or a feed needs more |

### 3.3 What it shows that a public page must not

| Shown | Where |
|---|---|
| The history location: a bucket name or a folder path | `M/services/html-dashboard.service.ts:109-119` |
| The store's error text, with the location again | `M/services/html-dashboard.service.ts:131-137` |
| Internal check names, in the text and in page URLs | `M/services/html-dashboard.service.ts:71-72,254` |
| Location names | `M/services/html-dashboard.service.ts:215-217` |
| Failure text with expected and actual values, and network errors | `M/services/html-dashboard.service.ts:266-270`, built by `M/services/run-history.service.ts:323-337` |
| Failing step labels, assertions, actual values, run ids | `M/services/html-dashboard-check.service.ts:283-332` |
| **Response excerpts** | `M/services/html-dashboard-check.service.ts:297-306`; off only with `--no-excerpts` |
| Check file path, description, schedule, alert channel names | `M/services/html-dashboard-check.service.ts:172-188` |
| Alert deliveries: channel, kind, HTTP status, reason | `M/services/html-dashboard-check.service.ts:130-169` |

- **On Lambda and Workers excerpts cannot be turned off:** `includesDashboardExcerpts: true` is fixed
  (`R/services/aws-lambda.handler-factory.ts:145`, `R/services/cloudflare-workers.handler-factory.ts:207`).
- Request headers and request bodies are not drawn on these pages. The failure details in the same store hold the full
  step result, so **the history bucket itself must never be public**.
- Redaction removes known secrets, not URLs or customer data. The guide already warns that publishing the site
  publishes endpoints and failure text (`docs/cli/guides/monitor-history-and-dashboard.md:135`).
- So a public page needs its own allow-listed model. Filtering this one would leak each time a field is added.

## 4. Alert channels

| Channel | Says | Notes |
|---|---|---|
| Slack | one card per route per run | repeats on **every failing run** (`M/services/slack-message.service.ts:107-117`) |
| Email | the same card as plain text | the same rule (`M/services/email.alert-channel.ts:78-91`), so once a minute while failing |
| PagerDuty | trigger and resolve, on change | the only one decided again next run when a send fails (`M/services/check-transition.service.ts:80-91`) |
| Webhook | `check.failed`, `check.recovered`, `check.missedRuns` on change; `run.completed` | Standard Webhooks signature and a stable id (`M/services/webhook.alert-channel.ts:76-95,123-135`) |

**Delivery rules** (`M/services/notification.service.ts`):

- Channels and events are sent one after another, inside the run (`:103-127`, `:201-207`).
- At most 2 retries, 30 s apart unless the provider says otherwise, up to 60 s (`:258-285`,
  `M/constants/slack-delivery.constant.ts:5-14`). One retryable failure ends retries on that channel for the rest of
  the run (`M/services/notification.service.ts:265,300-302`).
- **There is no queue and no outbox.** Apart from PagerDuty, a message that fails its retries is never sent again. The
  state still moves on, by design (`M/services/monitor-run.service.ts:51`). A receiver can therefore miss a
  `check.recovered` and must also read the summary.
- **State and history are written after the alerts** (`M/services/monitor-run.service.ts:200-226`). A stalled provider
  delays what a page can read by a minute or more per channel.

**Could they notify subscribers?** Webhook signing (`M/alert-channels.exports.ts:12-15`) and `IMailTransport` are the
reusable parts. The channel shape does not fit 10,000 subscribers:

1. Recipients are a list in `config.yml`, in Git (`M/schemas/monitor-settings.schema.ts:28-33`). Subscribers are
   personal data and change by themselves.
2. **One message goes to all of `to`** (`R/services/nodemailer.mail-transport.ts:61-66`), so every recipient would see
   the others' addresses.
3. `IMailMessage` has no HTML, no headers and no unsubscribe link (`M/interfaces/i-mail-message.ts:7-16`).
4. Each send opens and closes its own connection (`R/services/nodemailer.mail-transport.ts:59,71`). At an assumed
   1 second each, 10,000 sends take 2.8 hours (derived), inside a run that should end within its minute.
5. Results are per event, not per person: no bounce, no resume after a crash, no record of who was told.
6. `IAlertEvent` is about checks of a run (`M/interfaces/i-alert-event.ts:9-16`), not about an incident a person wrote.
7. Workers cannot send SMTP (`R/services/cloudflare-workers.handler-factory.ts:87`). There is no SMS and no Teams
   (`M/enums/alert-channel-kind.enum.ts:7-16`).

## 5. Runners

| Runner | Long-running | Listens for HTTP | Storage | One run at a time | Could host an admin with sign-in |
|---|---|---|---|---|---|
| `monitor run` in CI | no | no | `actions/cache`, or a bucket (`T/github-monitor-workflow.yml:43-51,56-69`) | `concurrency` group (`:30-32`) | no |
| `monitor daemon` | **yes** (`M/services/monitor-daemon.service.ts:97-99`) | **no** | disk, S3, Cloud Storage | single loop | only with a new server beside it |
| Docker | yes, runs the daemon (`docker/monitor/Dockerfile:106`) | no port; health is a file | volume `/state` (`:97`) | as the daemon | as the daemon |
| `monitor serve` | yes, where the host keeps it up | **only `POST /run`**; all else 404 (`C/services/monitor-serve.service.ts:90-93`) | disk, S3, Cloud Storage | 429 while one runs (`:94-97`) | no: no auth in code (`:24-25`) |
| Cloud Run | not promised: at most 1 instance, 1 request (`T/gcp-service.yaml:33-35`) | as `serve`, private by IAM (`T/gcp-deploy-cloud-run.sh:102-114`) | Cloud Storage | one instance, and a generation check on the state | not this service, which only the scheduler may call |
| Cloudflare Workers | no | **no `fetch` handler**, cron only (`R/services/cloudflare-workers.handler-factory.ts:267-271`) | D1 and R2 | D1 lease | the platform could; the bundle does not |
| AWS Lambda | no | no URL; a schedule calls it (`T/aws-lambda-template.yaml:101-106`) | S3 | reserved concurrency 1 (`:58`) | no |

- **The D1 lease** is one row, taken with a guarded `UPDATE` and held for at most 15 minutes
  (`R/constants/d1-statements.constant.ts:15-24`, `R/services/d1.run-lease.ts:22-29`). A run that dies without giving it
  back blocks the monitor for that long. It guards runs, not edits: a second writer needs its own revision check.
- **The only store with rows is D1.** The rest are a file or an object store: one writer per key, and no queries.
- **The daemon and a page on one host fail together.** Static pages in a bucket survive, showing the last state.
- **The heartbeat** pings an outside URL after each run, once everything is written
  (`M/services/monitor-run.service.ts:227`), and on a daemon's quiet pass (`M/services/monitor-daemon.service.ts:168-184`).
  It is the existing signal for "the monitor has stopped".

### 5.1 At 100 checks a minute

1. **The time budget is tight.** 100 checks, 4 at a time, in 60 s leaves 2.4 s per check (derived). The daemon never
   overlaps runs (`M/services/monitor-daemon.service.ts:33-39`), so a slower run skips fires.
2. **It is slowest in an outage, when the page matters most.** If all 100 checks hang to the 30 s default, a run takes
   12.5 minutes (derived), and about twice that with one retry. No new state is written until it ends.
3. **Lambda can lose the outage altogether.** The template stops a run at 300 s (`T/aws-lambda-template.yaml:55`), and
   the Cloud Run request limit is the same (`T/gcp-service.yaml:36`). Alerts, state and history all come after the last
   check (§1.1). About 40 checks hanging to the default timeout reach 300 s (derived); on Lambda nothing is then sent or
   stored. Neither [M16 §13](../phase-3/m16-serverless-runners-design-v1.md) nor
   [M17 §9](../phase-3/m17-monitor-gaps-design-2-v1.md) lists this. It was found by reading and not reproduced.

## 6. Configuration

- `monitors/config.yml` has `channels`, `heartbeat`, `history` and `quorum`
  (`M/schemas/monitor-settings.schema.ts:112-125`, `M/interfaces/i-monitor-settings-file.ts:10-19`): what several checks
  share. A check file holds `name`, `description`, `schedule`, `alerts` and `steps`
  (`M/interfaces/i-monitor-check-file.ts:10-42`).
- **Where a component mapping fits by precedent.** Shared things are declared by name in `config.yml` and checks point
  at them by name, as `channels` and `alerts:` do. A component also has a public name, an order and a group, which are
  about the page and not about one check, so a shared file is the natural home. A component with no check at all must
  be possible there too.
- **A change to `config.yml` reaches the bundled runners only by a new bundle and deploy**: they read the files from the
  bundle (`R/services/aws-lambda.handler-factory.ts:104`). Incidents typed by people cannot live there.
- **An error in `config.yml` switches off all its settings** for that run
  (`M/services/check-file-loader.service.ts:21-22,64-65,159-180`). A mistake in a new status-page key would silence the
  named alert channels. That is a reason to weigh a separate file.

A new key must follow:

| Rule | Where |
|---|---|
| `additionalProperties: false` everywhere, so a misspelt key is an error (P1) | `M/schemas/monitor-settings.schema.ts:109-114` |
| Names match `^[a-z0-9][a-z0-9-]*$` | `M/schemas/monitor-step.schema.ts:22` |
| An `I…Config` interface in `interfaces/`, exported with the settings | `M/monitor-settings.exports.ts:7-16` |
| Secrets only as `{{env.NAME}}`; a literal is `Monitor/LiteralSecret` | `M/constants/monitor-literal.constant.ts:36`, `M/schemas/monitor-settings.schema.ts:7-10` |
| Schema faults are `Monitor/CheckFileInvalid` with line, column and key path | `M/services/check-file-schema.service.ts:85-110` |
| An unknown reference has its own code and says how to fix it, as `Monitor/AlertChannelUnknown` does | `M/services/check-file-semantic.service.ts:125-130` |
| Each code is one row: code, severities, owner, meaning. The F4 catalogue is checked against it by `pnpm harness` | `packages/diagnostics/src/constants/stainlex-diagnostics.constant.ts:154-200` |
| The schema prints with `monitor schema --settings`, and is precompiled for the runners | `docs/cli/guides/monitor-history-and-dashboard.md:87`, `M/ports/schema-validator-source.port.ts` |

## 7. Web, sign-in, sessions, rate limits and email in the repo

`mcp-server/` below is `packages/targets/typescript/runtime/mcp-server/`.

| What | Where | Reusable? |
|---|---|---|
| SMTP | `R/services/nodemailer.mail-transport.ts:115-127`: nodemailer 10.6.6, MIT-0, TLS required, 30 s timeouts | Yes, as an adapter; the message shape must grow (§4) |
| Webhook signing | `M/services/standard-webhook-signature.function.ts` | Yes, exported |
| A small HTTP server | `C/services/monitor-serve.service.ts:55-81` (one route) | As a pattern for start, stop and single flight only |
| Host and origin checks, header and body limits | `mcp-server/src/http-guard.ts`, `mcp-server/src/http-limits.ts` | **Not by import.** They are SDK runtime files, and the target package exports only its root (`packages/targets/typescript/package.json:6-12`) |
| OAuth resource description | `mcp-server/src/oauth-resource.ts` | No. It points clients at someone else's sign-in and does not check tokens (lines 23-25) |
| OAuth sign-in and consent pages | `mcp-server/cloudflare-worker/src/sign-in.ts` | No. They issue tokens to MCP clients through `@cloudflare/workers-oauth-provider`, on Cloudflare only |
| Markdown made safe for HTML | `packages/targets/docs/runtime/lib/description-html.ts:14-50` | Not by import (docs runtime). The rule set is a good reference for incident text |
| Astro and Starlight site | `packages/targets/docs/runtime/` | No. It ships into a customer's SDK docs site, may import only `sdk-model` and `writer-kit`, and needs a site build per change |

**There is no user account, session, password, OIDC sign-in, role, audit log or inbound rate limit in stainlex's own
code.** The nearest plan is the Studio, whose spec has users and permissions in Postgres and leaves authentication open
([F43](../../02-spec/f43-studio.md), "Storage" and "Access"). It is not built; `apps/` holds only `action` and `cli`.

## 8. Package rules

- **Place.** Libraries are `packages/<name>`, programs `apps/<name>` (`pnpm-workspace.yaml:1-4`). `@stainlex/core` is
  the one composition root, and each package exports a `create…Module()`
  ([architecture v2](../architecture-v2.md), "The composition root").
- **Precedent for building on the monitor.** `packages/postman` and `packages/monitor-runners` both depend on
  `@stainlex/monitor` through its exports, and the monitor does not depend back. The runner package keeps the AWS SDK
  and nodemailer out of `@stainlex/monitor`.
- **What is checked.** `tools/check-file-placement.mjs:76-117` fixes the folder for each file suffix. The same tool
  limits what targets, `artefacts` and the shipped trees may import. **No tool checks layering between ordinary
  packages**; architecture v2 says so ("two import rules, not a general layering rule"). A new port's role noun needs a
  row in that table.
- **Size limits** (`eslint.config.mjs`, `budget`): 300 lines a file, 60 a function, 15 statements, complexity 8,
  cognitive 10, depth 3, 4 parameters. Tests: 800 and 400. No `eslint-disable`.
- **Little headroom in the monitor** (counted lines): `index.ts` 300, `dashboard-model.service.ts` 285,
  `html-dashboard-check.service.ts` 284, `run-history.service.ts` 271.
- **Other rules.** No `process.env` outside `EnvService` and the runner's reader, no `console` outside reporters, time
  only from `IClock`. The Workers runtime holds no `node:` import, `eval` or `new Function`
  ([M16 §14](../phase-3/m16-serverless-runners-design-v1.md)).
- **Dependencies** (`pnpm-workspace.yaml`): at least 7 days old, provenance never downgraded, no git or tarball
  sub-dependencies, install scripts only by name.
- **Licences.** The product is AGPL-3.0-or-later (D128). No tool was found that checks a dependency's licence. The
  practice is a check by hand in the task that adds it, as the
  [M17 plan](../phase-3/m17-monitor-gaps-plan-tasks-2-v1.md) asked for nodemailer. Technology choices go on the stack
  decisions pages; [v8](../stack-decisions-v8.md) is the newest.
- **A new command** also touches the command groups, the effects golden file, the generated CLI reference and the agent
  skill (`C/constants/cli-command-groups.constant.ts`, `C/constants/command-effects.golden.json`, `docs/cli/commands/`).

## 9. Planning precedent and free numbers

**Pages per milestone in phase 3**, from [its index](../phase-3/index.md):

| Page | Content |
|---|---|
| `m<N>-<name>-design-v1.md`, then `-design-2-` | decisions for the maintainer first (§0), evidence, options, failure modes at target load, security, tests, risks |
| `-design-appendix-v1.md` | the one copy of each shape: ports, config, stored layout, payloads, diagnostics, acceptance tests, UNCONFIRMED register |
| `-plan-v1.md`, then `-plan-tasks-2-` | constraints, review focus, task index, order, estimate, briefs |
| `-names-to-confirm-v1.md`, `-proof-v1.md`, mockups | names for the maintainer; proof after the build; mockups before any page is built |

A page stays near 400 lines (`tools/verify-wiki.py`, "PAGE BUDGET"). Pages are versioned and never overwritten. Later
phase 3 milestones have a decision log each, such as [M20's](../../06-decisions/decision-log-phase-3-m20-v1.md).

| Series | Last used | Promised to others ([phase 3 plan v2 §2](../phase-3-plan-v2.md)) | Next free |
|---|---|---|---|
| Feature | F49 | none | **F50** |
| Milestone | M20 | M21, docs extras, outline only | **M22** |
| Decision | D229 | D230–D239, M12's close of phase 3 | **D240** |
| Task | 1573 (M20) | 1574–1599 M20; 870–899 M12; "1600+" M21, with no upper end | **1700**, if M21 keeps 1600–1699 |

- M23 to M39 in old pages are phase 1 **ruling** ids. No F50 or M22 was found on any local or fetched remote branch.
- **Phase.** Phase 4 is the Studio (F43) and the language server (F44) and completes v1.0. Phase 5 is more languages,
  phase 6 Terraform and SQL ([build order](../../05-roadmap/build-order.md), the D168 note). No roadmap page mentions a
  status page. F48 joined its phase through a decision (D132) and a dated note, so F50 needs the same. Phase 4 is the
  next open phase; whether F50 blocks v1.0 is the maintainer's choice.
- **Non-goals.** "A hosted SaaS, accounts, or telemetry" is excluded ([non-goals](../../05-roadmap/non-goals.md)).
  Sign-in to a page a team hosts itself is not an account with stainlex, as with the Studio, but a decision should say so.

## What this means for the design

1. **Reuse as is:** checks, state, history stores, the daily fold, claims, webhook signing, pages written as static files.
2. **New: a public model** built from an allow-list, never the dashboard's model with fields removed.
3. **New: a store for what people write** (incidents, maintenance, subscribers), apart from history and `config.yml`.
4. **New: an admin with sign-in.** Nothing in the repo provides one, and no runner serves pages today.
5. **New: a subscriber outbox**, one message per person, that survives a restart. It is not another `IAlertChannel`.
6. **New: component mapping**, with a rule for degraded, skipped and "no data".
7. **Refactor first: retention.** Split daily rollups from raw records, and shrink the summary rewritten every minute.
8. **Refactor first: an outage log** with start and end, and a "failed" transition computed once.
9. **Refactor first: bound a run's length**, or write before it can be killed, or an outage may never reach the page.
10. **Refactor first:** split the full files, and export the escaping, chart and theme pieces.
11. **Fix on the way:** `--dashboard s3://` on the CLI, and excerpts that cannot be turned off on Lambda and Workers.
12. **The page must say how old its data is**, since static pages outlive the monitor that writes them.
