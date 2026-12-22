---
title: M17 monitor gaps design appendix (v1) — shapes, settings file, stored layout, payloads, rows, audit, UNCONFIRMED
version: 1
status: draft 2026-12-15, every shape pending the maintainer's decisions (design §0) and names page
milestone: M17
---

# M17 monitor gaps design appendix

The canonical shapes of the [M17 design](m17-monitor-gaps-design-v1.md) and its [part 2](m17-monitor-gaps-design-2-v1.md).
A task brief on the [M17 plan](m17-monitor-gaps-plan-v1.md) cites a section here and never restates it. Paths are
under `packages/monitor/src/` unless they name `packages/monitor-runners/src/` (`runners/`). Every name is on the
[names page](m17-monitor-gaps-names-to-confirm-v1.md) and may change; every shape assumes the recommended options.

## §A Ports and interfaces

### A.1 New ports

| Port | Method | Adapters |
|---|---|---|
| `IAlertChannel` (`ports/alert-channel.port.ts`) | `deliver(event: IAlertEvent, signal): Promise<IDeliveryOutcome>`; `kind: AlertChannelKind` | `SlackAlertChannel` (wraps `SlackMessageService` + `ISlackNotifier`), `EmailAlertChannel`, `PagerDutyAlertChannel`, `WebhookAlertChannel` (`services/*.alert-channel.ts`) |
| `IMailTransport` (`ports/mail-transport.port.ts`) | `send(message: IMailMessage, signal): Promise<IMailSendOutcome>` | `NodemailerMailTransport` (`packages/core`, Node only); `RefusingMailTransport` (Workers) |
| `IRunHistoryStore` (`ports/run-history-store.port.ts`) | `writeRecord(record)`, `writeFailureDetail(detail)`, `readSummary(location)`, `listSummaries()`, `writeSummary(summary, revision)`, `readFailureDetails(location, check, kept)`, `prune(location, before, failureDetailKept)` | `FileRunHistoryStore`; `runners/`: `S3RunHistoryStore`, `R2RunHistoryStore`, `GcsRunHistoryStore`, `D1RunHistoryStore`; `RoutingRunHistoryStore` by URL scheme |
| `IAlertClaimStore` (`ports/alert-claim-store.port.ts`) | `latestClaim(check): Promise<IAlertClaim \| null>`; `createClaim(claim): Promise<ClaimCreateOutcome>` (`created`, `exists`, `unavailable`) | one per history adapter, same files |
| `IHeartbeat` — none: the heartbeat is two `IHttpRequester` calls inside `HeartbeatService` | — | — |

### A.2 Report additions (`schemaVersion: 1`, all optional)

| Field | Type | Meaning |
|---|---|---|
| `runId` | string | sortable id of the run |
| `location` | string | §7.3 of design 2 |
| `deliveries` | `IDeliveryResult[]` | one per channel message |
| `heartbeat` | `IHeartbeatResult \| null` | `{ status: pinged \| failed \| notConfigured, url: "{{env.NAME}}", reason }` |
| step `condition` | `IConditionEvidence \| null` | A.5 |

`IDeliveryResult`: `channel` (name), `kind` (`slack`, `email`, `pagerduty`, `webhook`), `event` (`run`, `failed`,
`recovered`, `missedRuns`, `trigger`, `resolve`), `checks` (names), `status` (`sent`, `failed`, `notSent`,
`deduplicated`), `attempts`, `httpStatus` (number or `null`), `reason` (redacted, or `null`), `claimedBy` (location
or `null`). Enums: `AlertChannelKind`, `DeliveryStatus` (`MonitorNotificationStatus` plus `deduplicated`).

### A.3 Run record (`IRunHistoryRecord`)

`schemaVersion: 1`, `runId`, `location`, `label`, `startedAt`, `finishedAt`, `isFailing`, `deliveries`,
`heartbeat`, `diagnosticCodes` (sorted unique), `checks: IRunHistoryCheck[]` sorted by name. `IRunHistoryCheck`:
`name`, `status`, `attempts`, `durationMs`, `recovered`, `missedRuns`, `failure` (`null` or `{ stepIndex, stepLabel,
summary }`, summary at most 300 characters, redacted). A failure detail (`IRunFailureDetail`) is `runId`, `location`,
`startedAt` and the full redacted `IMonitorCheckResult`.

### A.4 Summary (`IRunHistorySummary`)

`schemaVersion: 1`, `location`, `updatedAt`, `checks: IRunHistoryCheckSummary[]`. Per check: `name`, `recent`
(newest 50 `{ startedAt, status, durationMs }`), `days` (newest `keepDays` `{ date, runs, failures, missedRuns,
latencyBuckets: number[16] }`), `lastFailure` (`{ startedAt, runId, summary }` or `null`), `openClaim` (`null` or
the claim's sequence). Latency bucket bounds: `historyLatencyBucketBoundsMs` (constant), powers of two from 16 ms to
over 262,144 ms; p50 and p95 are the bucket bound reached, so they are approximate.

**Amendment 2026-12-22 (task 1251, ruling R49).** `IRunHistoryCheckSummary` gains the optional `lastClaimSeq` (a number): the
newest alert-claim sequence the location has seen for the check, folded from its state. A location lists a check's
claims when another location's summary has seen a newer one, so steady runs cost no extra reads. `openClaim` now follows
from it (odd sequences are `open`; claims alternate from `open` at 1). It is absent until a quorum claims or reads a
claim, so a summary written without a quorum is unchanged. Source: the 1251 lane's `i-run-history-check-summary.ts`.

### A.5 Condition step

`IMonitorConditionConfig`: `left: string`, `is: ComparisonOperator`, `right?: string | number | boolean | null`.
`IMonitorStepConfig` gains `if?: IMonitorConditionConfig` and `steps?: IMonitorStepConfig[]`, and
`unconverted?: IUnconvertedStep`. `ILoadedStep` gains `guard?: { blockIndex: number; condition:
IMonitorConditionConfig }`. `IConditionEvidence`: `left` and `right` as resolved (redacted), `is`, `isMet`.
`IUnconvertedStep`: `from: 'runscope'`, `stepType`, `sourcePath`, `reason`, `action`. The check file gains
`alerts?: string[]` and `unconverted?: IUnconvertedSetting[]` (`from`, `field`, `sourcePath`, `reason`, `action`).

### A.6 State addition

`IMonitorCheckState.openIncidents?: string[]`: names of PagerDuty channels with a delivered, unresolved trigger, sorted.

## §B `monitors/config.yml`

```yaml
channels:
  team-slack: { slack: { webhook: "{{env.SLACK_WEBHOOK}}" }, default: true }
  oncall:
    pagerduty: { routingKey: "{{env.PD_ROUTING_KEY}}", severity: error, dedupKeyPrefix: checkout }
  api-team-mail:
    email: { smtp: "{{env.SMTP_URL}}", from: monitor@example.com, to: [api-team@example.com] }
  incident-hook: { webhook: { url: "{{env.HOOK_URL}}", secret: "{{env.HOOK_SECRET}}" } }
heartbeat: { url: "{{env.HEARTBEAT_URL}}", failUrl: "{{env.HEARTBEAT_FAIL_URL}}" }
history: { keepDays: 30, failureDetailKept: 100 }
quorum: { minFailingLocations: 2 }
```

Rules: a channel holds exactly one of `slack`, `email`, `pagerduty`, `webhook`, plus `default` (boolean). Channel
names follow the check-name pattern. Every secret-bearing value (`webhook`, `smtp`, `routingKey`, `url`, `secret`,
heartbeat URLs) must be exactly `{{env.NAME}}` (`Monitor/LiteralSecret` otherwise). `keepDays` 1–400;
`failureDetailKept` 0–1,000; `minFailingLocations` 1–19. A check's `alerts:` names must exist (`Monitor/AlertChannelUnknown`).
A check with `slack:` and `alerts:` gets both. `severity` is one of PagerDuty's `critical`, `error`, `warning`,
`info` (UNCONFIRMED list, G6).

## §C Stored layout

### C.1 Object stores and the file store

| Key under the history prefix | Written | Content |
|---|---|---|
| `runs/<location>/<yyyy-mm-dd>/<startedAt>-<runId>.json` | each run, create | A.3 |
| `failures/<location>/<check>/<startedAt>-<runId>.json` | each failed check, create | A.3's detail |
| `summary/<location>.json` | each run, conditional replace | A.4 |
| `claims/<check>/<seq>.json` | on a quorum change, create-only | C.3 |

`--history` takes a directory, `s3://bucket/prefix`, `gs://bucket/prefix`, or on Workers the R2 binding
`STAINLEX_MONITOR_HISTORY_BUCKET`; runners read `STAINLEX_MONITOR_HISTORY` (names to confirm). Dashboard output keys:
`index.html`, `checks/<check>.html`.

### C.2 D1

`_stainlex_monitor_run (runId TEXT PRIMARY KEY, location TEXT, startedAt TEXT, document TEXT)` with an index on
`(location, startedAt)`; `_stainlex_monitor_failure (runId, location, checkName, startedAt, document, PRIMARY KEY
(runId, checkName))`; `_stainlex_monitor_summary (location TEXT PRIMARY KEY, version INTEGER, document TEXT)`;
`_stainlex_monitor_claim (checkName TEXT, seq INTEGER, document TEXT, PRIMARY KEY (checkName, seq))`. Per run: 1 run
row, ≤100 failure rows in an outage, 1 summary row. Added to `monitor-d1-schema.sql`.

**Amendment (2026-12-18, task 1212, ruling R25): the D1 summary is chunked.** Raw 14 G4 (CONFIRMED) holds a D1 string, BLOB
or row to 2,000,000 bytes and a statement to 100,000 bytes. A whole summary at the plan's 100 checks is 0.75 MB as
compact JSON for a busy check at the default 30 days (worst case, every count saturated: 0.95 MB) and 5.1 MB at 400 days (worst case 7 MB), so one `document` row cannot hold it.
`_stainlex_monitor_summary` is therefore `(location TEXT PRIMARY KEY, version INTEGER, chunkCount INTEGER)`, the commit record, and
`_stainlex_monitor_summary_chunk (location TEXT, version INTEGER, chunkIndex INTEGER, document TEXT, PRIMARY KEY (location,
version, chunkIndex))` holds the summary as compact JSON in pieces of at most 90,000 bytes (under the statement limit whether or
not a bound value counts toward it, UNCONFIRMED). A run inserts the new version's chunks, commits with `UPDATE ... SET version =
new WHERE location = ? AND version = old` (the first write is `INSERT OR IGNORE`; zero changes is `Monitor/HistoryConflict`), then
deletes the older versions' chunks, ignoring a failure. A reader reads the header and only that version's chunks, so a write that
failed before the commit is invisible; prune sweeps chunks of non-current versions. Rows written per run: 1 run row, N new
chunks, 1 header, N old chunks deleted (if deletes bill as writes, UNCONFIRMED), plus 1 per failed check: 2 + 2N, which is 4 for a
small summary and 20 at 100 checks and 30 days (N = 9), 28,800 a day at a 1-minute schedule (40,320 at 60 days, 169,920 at 400 days), against 100,000 free.
Whether D1's `batch` is a transaction is UNCONFIRMED, so the write does not rely on it.

### C.3 Claim

`IAlertClaim`: `check`, `seq` (1, 2, …), `kind` (`open` or `resolve`), `location` (the winner), `claimedAt`, `runId`,
`failingLocations`, `freshLocations`. A location finds the latest claim by listing `claims/<check>/` (zero-padded
`seq`, newest last) or by `SELECT … ORDER BY seq DESC LIMIT 1`, and caches the last seen `seq` in its own state.

## §D Payloads

### D.1 PagerDuty (PD-SEND, PD-REF)

`POST https://events.pagerduty.com/v2/enqueue`, body `{ routing_key, event_action: "trigger" | "resolve", dedup_key:
"<prefix>/<check>", payload: { summary, source: "<location> · <label>", severity, timestamp: startedAt, component:
<check>, custom_details: { stepLabel, failure, runId, location } } }`; `payload` is sent on `trigger` only.
`event_action` spellings are UNCONFIRMED until spike 1200 (G1).

### D.2 Email

`From` and `To` from the channel; `Subject`: the Slack card's top line in plain text (appendix B of M13), at most 200
characters; `text/plain` body: the failure blocks of the Slack card in plain text, the report location, the runner
line. No HTML part.

### D.3 Webhook

Body `{ type, id, timestamp, data }`, `type` one of `check.failed`, `check.recovered`, `check.missedRuns`,
`run.completed`; `data`: `runId`, `location`, `label`, `check` (name, status, failure summary, step, attempts,
`failingSince`, `missedRuns`), `reportLocation`. Headers `content-type: application/json`, `webhook-id` (= `id`, a
hash of `runId`, channel and check, stable across retries), `webhook-timestamp` (Unix seconds),
`webhook-signature: v1,<base64 HMAC-SHA256 of "id.timestamp.body">` with the base64-decoded secret after `whsec_`
(SW-SPEC).

**Amendment 2026-12-19 (task 1222b, ruling R33).**

- `check.failed` is sent once per change to failing, on the first failing run, with `failingSince` set to that run's
  start; a repeat failing run sends none, like PagerDuty's trigger. `check.recovered` (with `failingSince`) and
  `check.missedRuns` are as before, and `run.completed` is sent under `notify: every-run` only.
- The `webhook-id` hashes `runId`, the channel's name and a `check` value that is `<type>:<check name>` for a check
  event and the fixed `run.completed` for the run event, so no two events of one run on one channel share an id. It is
  still stable across retries.
- The signing secret is validated when the delivery is made, because it is only known once `{{env.NAME}}` is resolved:
  anything but `whsec_` followed by non-empty base64 fails the delivery without sending, and the reason names the
  variable, never the value.

## §E New `Monitor/*` rows and acceptance tests

| Code | Severity | Raised when |
|---|---|---|
| `Monitor/HistoryUnwritable` | Warning | a record or failure detail cannot be written |
| `Monitor/HistoryConflict` | Warning | the summary changed since read |
| `Monitor/HistoryUnreadable` | Warning | `dashboard` or quorum cannot read a summary |
| `Monitor/DashboardUnwritable` | Warning | the dashboard cannot be written |
| `Monitor/AlertChannelUnknown` | Error | `alerts:` names a channel `config.yml` lacks |
| `Monitor/AlertSecretMissing` | Error | a channel's `{{env.NAME}}` is unset |
| `Monitor/AlertDeliveryFailed` | Error | a channel did not accept a message after its retries |
| `Monitor/BundleChannelUnsupported` | Error | an email channel in a Workers bundle |
| `Monitor/HeartbeatFailed` | Warning | a heartbeat ping failed |
| `Monitor/QuorumUnavailable` | Warning | the quorum could not be read or claimed; alerting alone |
| `Monitor/StepUnconverted` | Warning | a check holds an `unconverted` step |
| `Monitor/CheckUnconverted` | Info | a check holds an `unconverted` list |
| `Monitor/ConditionUnresolved` | Error | a condition's template has no value |

Acceptance tests (named in their tasks): `m17-history-acceptance-1` (a run writes a record and summary per store, a
second run updates the summary, retention deletes an old day); `-2` (two runs overlap only on different locations;
no key collides). `m17-dashboard-acceptance-1` (the site opens from `file://` with no request; a check page shows
the failure detail). `m17-alerts-acceptance-1` (one failing then recovering check: Slack, email, PagerDuty trigger
then resolve with one `dedup_key`, a signed webhook verified by a reference Standard Webhooks verifier); `-2` (PagerDuty
`500` then `202` on the next run; `openIncidents` right). `m17-heartbeat-acceptance-1` (`url` on a failing API run;
`failUrl` when Slack is down; nothing for an unset heartbeat). `m17-locations-acceptance-1` (three locations, one
store, `minFailingLocations: 2`: one location failing sends nothing; two send one trigger and one Slack message; recovery
sends one resolve); `-2` (claims unavailable: each location alerts, `QuorumUnavailable`). `m17-condition-acceptance-1`
(true and false blocks, retry re-evaluation, Workers bundle runs it). `m17-import-acceptance-1` (every `manual` item of
the four fixtures has exactly one marker; a condition with known fields converts).

## §F Importer audit

| Runscope input | Today | Proposed |
|---|---|---|
| `condition` step | manual, step left out | block step; marker when not convertible |
| conditional loop, `mcp`, `websocket`, `curl`, `incoming` | manual, left out | step marker |
| `ghost-inspector` (RS-API) / `ghost` | manual, left out; `ghost-inspector` reported as "not on the mapping page" | both spellings mapped; step marker |
| `subtest` | `use` step or stub (unchanged) | unchanged |
| `skipped: true` | written, runs; report only | written, plus a check marker naming the step |
| `emails` | Slack route trigger or manual | an email channel in `config.yml` when absent, `alerts:` on the check (`withChanges`); recipients copied, never secrets |
| `webhooks` | manual | a webhook channel (`withChanges`: payload differs); URL moved to `{{env.NAME}}` |
| PagerDuty integration | manual | a PagerDuty channel; routing key to `{{env.NAME}}`, never copied (integration shape UNCONFIRMED, G7) |
| other integrations, threshold triggers | manual | check marker |
| `regions`, `remote_agents` | manual | check marker pointing at the locations guide |
| `verify_ssl: false`, client certificate, `preserve_cookies`, `stop_on_failure`, uploaded libraries | manual | check marker |
| schedules beyond the first | manual | check marker |
| unknown fields | reported | check marker |

The importer writes `config.yml` only when it does not exist (never over a file, as today); otherwise it prints the
channel block in the report under "Add to config.yml".

## §G UNCONFIRMED register

| Id | Item | Confirmed by |
|---|---|---|
| G1 | PagerDuty `event_action` spellings `trigger`, `acknowledge`, `resolve` (not on the pages read) | 1200 |
| G2 | Slack error-body to status-code mapping (SL-HOOK lists bodies, not codes) | 1200; match on status |
| G3 | R2 `onlyIf` create-only form (a condition that fails when the key exists) | 1200 |
| G4 | D1 maximum row size and statement size | 1200 |
| G5 | Better Stack heartbeat methods (`GET` assumed) | 1200 |
| G6 | PagerDuty `severity` values | 1200 |
| G7 | Runscope PagerDuty integration and email field shapes in an export | 1240 (a real export) |
| G8 | Runscope comparison names beyond `runscopeComparisons`' confirmed ones | 1240 |
| G9 | Better Stack and Checkly history views and status-page retention | not needed to build |
| G10 | `nodemailer` licence and release age against the supply-chain rules | 1220 |
