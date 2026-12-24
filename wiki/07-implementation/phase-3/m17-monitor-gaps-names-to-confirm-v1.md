---
title: M17 monitor gaps names to confirm (v1)
version: 1
status: confirmed 2026-12-15
milestone: M17
---

# Monitor gaps names to confirm (v1)

Every new user-facing **stainlex** `monitor` name the [M17 design](m17-monitor-gaps-design-v1.md) proposes, with
alternatives and a recommendation, for the maintainer to rule on before task 1201 starts. Naming is
suggest-and-confirm: nothing here is final. The rules are in
[naming conventions](../conventions/naming-conventions-v1.md), and the M13 and M16 names are on
[their](m13-monitor-names-to-confirm-v1.md) [pages](m16-serverless-runners-names-to-confirm-v1.md). User-facing names
(sections 1–5) break files, scripts or alert rules once released, so they come first; internal code names (section 6)
cost only a refactor and follow the M16 ruling of 2026-12-14 (deferred where only internal).

## 1. Commands and flags

**Confirmed by the maintainer on 2026-12-15.** Every name below is kept as listed, except three: `quorum.minLocations` becomes
`quorum.minFailingLocations`, `openAlerts` becomes `openIncidents`, and `--dashboard-no-excerpts` becomes `--no-excerpts`.
A delivery records `deduplicated` and `claimedBy`. The other designs and plans already use these names.

| Name | Where | Alternatives | Recommendation |
|---|---|---|---|
| `monitor dashboard` | new command | `monitor history`; `monitor report` | Keep. It writes a dashboard; `report` is already the per-run HTML file |
| `--history <dir\|s3://…\|gs://…>` | `run`, `daemon`, `serve`, `dashboard` | `--history-store`; `--store` | Keep. Pairs with `--state` |
| `--dashboard <prefix>` | `run`, `daemon`, `serve` | `--dashboard-out`; `--write-dashboard` | Keep |
| `--out <dir\|prefix>` | `dashboard` | `--output` | `--output`, to match `monitor init --output` |
| `--no-excerpts` | `dashboard`, and with `--dashboard` | `--no-excerpts`; `--redact-bodies` | `--no-excerpts`: shorter, and commander's `--no-` form reads naturally |
| `--location <id>` | `run`, `daemon`, `serve` | `--region`; `--site` | Keep. Not every place is a cloud region (CI, an office); Runscope says "locations" (BM-LOC) |
| `monitor schema --settings` | `schema` | `monitor schema settings`; `--file settings` | Keep. A flag, as the schema command prints one schema at a time |

## 2. Files and environment variables

| Name | Where | Alternatives | Recommendation |
|---|---|---|---|
| `monitors/config.yml` | the settings file | `settings.yml`; `alerts.yml`; `stainlex-monitor.yml` | Keep. It holds more than alerts (heartbeat, history, quorum) |
| `STAINLEX_MONITOR_HISTORY` | runners | `STAINLEX_MONITOR_HISTORY_PREFIX` | Keep. Same prefix rule as M16 (decided 2026-12-12) |
| `STAINLEX_MONITOR_HISTORY_BUCKET` | Workers R2 binding | `STAINLEX_MONITOR_HISTORY_R2` | Keep. Matches `STAINLEX_MONITOR_REPORT_BUCKET` |
| `STAINLEX_MONITOR_DASHBOARD` | runners | `STAINLEX_MONITOR_DASHBOARD_PREFIX` | Keep |
| `STAINLEX_MONITOR_LOCATION` | runners | `STAINLEX_MONITOR_REGION` | Keep, as `--location` |
| `STAINLEX_MONITOR_S3_ENDPOINT` | runners (G-21) | `STAINLEX_MONITOR_STORE_ENDPOINT` | Keep. It is the S3 adapter's endpoint |
| store keys `history/runs/…`, `history/failures/…`, `history/summary/…`, `history/claims/…` | stores | `runs/…` at the prefix root | Keep, under the user's prefix |
| D1 tables `_stainlex_monitor_run`, `_stainlex_monitor_failure`, `_stainlex_monitor_summary`, `_stainlex_monitor_claim` | D1 | plural names | Keep. Singular, as `_stainlex_monitor_state` and `_stainlex_monitor_lease` |
| dashboard files `index.html`, `checks/<check>.html` | output | `check-<name>.html` | Keep |

## 3. YAML keys

| Name | Where | Alternatives | Recommendation |
|---|---|---|---|
| `channels` | `config.yml` | `alerts`; `notifiers`; `destinations` | Keep. `alerts` is the check's selector |
| `alerts: [names]` | check file | `notifyVia`; `channels` | Keep |
| `default: true` | a channel | `all: true`; `everyCheck: true` | Keep |
| `slack`, `email`, `pagerduty`, `webhook` | channel kinds | `pagerDuty` | Keep. Lowercase, as the provider names are written in URLs |
| `smtp`, `from`, `to` | email | `url`, `sender`, `recipients` | Keep. `smtp` says what the URL is |
| `routingKey`, `severity`, `dedupKeyPrefix` | pagerduty | `integrationKey` | Keep. PagerDuty's field is `routing_key` (PD-SEND) |
| `url`, `secret` | webhook | `signingSecret` | Keep |
| `heartbeat.url`, `heartbeat.failUrl` | `config.yml` | `heartbeat.okUrl`; `heartbeat.ping`, `heartbeat.fail` | Keep |
| `history.keepDays`, `history.failureDetailKept` | `config.yml` | `retentionDays`; `failuresKept` | Keep. `…Kept` matches `daemonReportsKept` |
| `quorum.minFailingLocations` | `config.yml` | `alertWhen.locations`; `minFailingLocations` | `minFailingLocations` is clearer about what is counted; choose one |
| `if`, `steps` | a condition step | `when`, `then`; `condition`, `steps` | `if`, `steps`. `if` is also a JSON Schema keyword, which only matters inside the schema source |
| `left`, `is`, `right` | `if` | `value`/`expected`; `actual`/`value` | Keep. Runscope's `left_value`/`right_value` (RS-API); `is` as in assertions |
| `unconverted` (step and check) | imported files | `todo`; `notImported`; `placeholder` | Keep. Says what it is |
| `from`, `stepType`, `field`, `sourcePath`, `reason`, `action` | a marker | — | Keep. `sourcePath`, `reason` and `action` are the import report's words |

## 4. Report, payload and state names

| Name | Where | Alternatives | Recommendation |
|---|---|---|---|
| `runId` | report, history, payloads | `id`; `runKey` | Keep |
| `location` | report | `region` | Keep, as `--location` |
| `deliveries` | report | `alerts`; `messages` | Keep. `notifications` stays for Slack |
| `deduplicated`, `claimedBy` | a delivery | `suppressed`; `claimedBy` | `deduplicated` and `claimedBy` (says who sent it) |
| `heartbeat.status`: `pinged`, `failed`, `notConfigured` | report | `sent` | Keep |
| `openIncidents` | state | `openIncidents` | `openIncidents`: it lists PagerDuty incidents |
| webhook event types `check.failed`, `check.recovered`, `check.missedRuns`, `run.completed` | payload | `monitor.check.failed` | Keep |

## 5. Diagnostic codes

| Name | Alternatives | Recommendation |
|---|---|---|
| `Monitor/HistoryUnwritable`, `Monitor/HistoryConflict`, `Monitor/HistoryUnreadable` | `Monitor/RunHistory…` | Keep. Same family as `StateUnwritable`, `StateConflict`, `StateUnreadable` |
| `Monitor/DashboardUnwritable` | — | Keep. As `ReportFileUnwritable` |
| `Monitor/AlertChannelUnknown`, `Monitor/AlertSecretMissing`, `Monitor/AlertDeliveryFailed` | `Monitor/Channel…` | Keep. `SlackWebhookMissing` stays for Slack |
| `Monitor/BundleChannelUnsupported` | `Monitor/BundleEmailUnsupported` | Keep. As `BundleScriptUnsupported` |
| `Monitor/HeartbeatFailed` | `Monitor/HeartbeatUnreachable` | Keep |
| `Monitor/QuorumUnavailable` | `Monitor/AlertClaimFailed` | Keep. Says what is lost |
| `Monitor/StepUnconverted`, `Monitor/CheckUnconverted` | `Monitor/ImportMarker` | Keep. Matches the YAML key |
| `Monitor/ConditionUnresolved` | `Monitor/ConditionVariableMissing` | Keep |

## 6. Code names (internal)

`IAlertChannel` and the `.alert-channel.ts` suffix, `IMailTransport` (`.mail-transport.ts`), `IRunHistoryStore`
(`.run-history-store.ts`), `IAlertClaimStore`, `IAlertEvent`, `IDeliveryResult`, `IDeliveryOutcome`, `DeliveryStatus`,
`AlertChannelKind`, `IRunHistoryRecord`, `IRunHistorySummary`, `IRunFailureDetail`, `IMonitorConditionConfig`,
`IConditionEvidence`, `IUnconvertedStep`, `IUnconvertedSetting`, `RunHistoryService`, `HeartbeatService`,
`QuorumService`, `DashboardModelService`, `HtmlDashboardService`, `NodemailerMailTransport`, `RefusingMailTransport`,
`historyLatencyBucketBoundsMs`, `historyRecentKept`. Recommendation: keep; `AlertChannelKind` follows
`MonitorRunnerTarget`'s enum family; `HeartbeatService` does work, so a verb-first alternative for its method is
`pingHeartbeat`. "Keep" on this page means "use the proposed name".
