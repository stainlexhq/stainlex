---
title: M17 monitor gaps names to confirm (v2, as built)
version: 2
status: confirmed 2026-12-22 (every name as built; `--out` kept)
milestone: M17
---

# Monitor gaps names to confirm (v2, as built)

[Version 1](m17-monitor-gaps-names-to-confirm-v1.md) (confirmed 2026-12-15) is kept unchanged. This page compares it
with the names in the code on `feat/m17-monitor-gaps` at `390a1e549` (checked with `git grep`, 2026-12-22) and lists
what changed or is new, for the maintainer to confirm. Naming is suggest-and-confirm: nothing marked "changed" or
"new" was final until confirmed.

**Confirmed 2026-12-22.** The maintainer confirmed every name on this page as built, and chose to keep `--out` for
`monitor dashboard` (not `--output`). Questions 1, 2, 3 and 5 of section 3 are answered by that; question 4 is a
behaviour question and stays open. Marks: **as planned** (built as v1 lists it), **changed (from → to)**, **new**. "Ruling" cites the
build ledger (`.superpowers/sdd/m17-monitor-gaps-plan-v1/progress.md`).

## 1. User-facing names (break files, scripts or alert rules once released)

### 1.1 Commands, flags, variables, store URLs

| Name | Mark | Where it lives | Note |
|---|---|---|---|
| `monitor dashboard` | as planned | `apps/cli/src/services/monitor-dashboard-command.service.ts` | |
| `--history <dir\|s3://bucket/prefix\|gs://bucket/prefix>` | as planned | `run`, `daemon`, `serve`, `dashboard` | `s3://bucket` and `gs://bucket` (no prefix) both accepted (ruling R37) |
| `--dashboard <prefix>` | as planned | `run`, `daemon`, `serve` | needs `--history`, else usage error exit 2 (`MonitorDashboardNeedsHistoryException`) |
| `--out <dir>` | as planned | `monitor dashboard` | v1's table recommended `--output`, but the confirmation kept `--out`; built as `--out`. Kept (confirmed 2026-12-22) |
| `--no-excerpts` | as planned | `monitor dashboard`, and `run`/`daemon`/`serve` with `--dashboard` | |
| `--location <id>` | as planned | `run`, `daemon`, `serve` | |
| `monitor schema --settings` | as planned | `packages/monitor/src/schemas/monitor-settings.schema.ts` | |
| `STAINLEX_MONITOR_HISTORY` | as planned | CLI, Lambda, Cloud Run | |
| `STAINLEX_MONITOR_HISTORY_BUCKET` | as planned | Workers R2 binding, `runner-environment.constant.ts` | |
| `STAINLEX_MONITOR_DASHBOARD` | as planned | CLI, Lambda, Workers; also commented in the aws, gcp and wrangler templates | |
| `STAINLEX_MONITOR_LOCATION` | as planned | runners | |
| `STAINLEX_MONITOR_S3_ENDPOINT` | as planned | runners (G-21); `s3-client-config.function.ts` | the only way to set the endpoint; no `s3+https://` URL form (ruling R40). `forcePathStyle: true` whenever it is set |
| `STAINLEX_MONITOR_S3_ACCESS_KEY_ID`, `STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY` | **new** (R41) | runners, aws template | Lambda reserves `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`; both-or-neither, a half-set pair is refused naming the missing variable (R43, R44) |
| `d1://STAINLEX_MONITOR_DB` | **new** (R37) | history location on Workers: `workersD1HistoryLocation` in `cloudflare-workers.handler-factory.ts` | the D1 opt-in, in the form `workersStatePath` already uses; R2 wins through its own binding |
| store keys `history/runs/…`, `history/failures/…`, `history/summary/…`, `history/claims/…` | as planned | `historyKeyRoot` in `run-history.constant.ts` | |
| D1 `_stainlex_monitor_run`, `_stainlex_monitor_failure`, `_stainlex_monitor_claim` | as planned | `d1-statements.constant.ts` | claim table is `(checkName, seq, document)` |
| D1 `_stainlex_monitor_summary` | **changed** (one row per location per check → a header row `(location, version, chunkCount)`) | `d1-statements.constant.ts` | ruling R25: the summary is stored as version-stamped chunks |
| D1 `_stainlex_monitor_summary_chunk` | **new** | `d1-statements.constant.ts` | `(location, version, chunkIndex, document)`, each chunk at most 90 KB (R25); re-apply `monitor-d1-schema.sql` to add the tables |
| dashboard files `index.html`, `checks/<check>.html` | as planned | `MonitorDashboardService` | |
| `monitors/config.yml` | as planned | settings file | |

### 1.2 YAML keys and payload fields

All YAML keys of v1 §3 are **as planned** in `monitor-settings.schema.ts`: `channels`, `alerts`, `default`, the kinds
`slack`/`email`/`pagerduty`/`webhook`, `smtp`/`from`/`to`, `routingKey`/`severity`/`dedupKeyPrefix`, `url`/`secret`,
`heartbeat.url`/`heartbeat.failUrl`, `history.keepDays`/`history.failureDetailKept`, `quorum.minFailingLocations`,
`if`/`steps`, `left`/`is`/`right`, `unconverted`. Report and state names of v1 §4 are as planned: `runId`, `location`,
`deliveries`, `deduplicated`, `claimedBy`, `heartbeat.status` (`pinged`, `failed`, `notConfigured`), `openIncidents`,
and the event types `check.failed`, `check.recovered`, `check.missedRuns`, `run.completed`. New or changed:

| Name | Mark | Where it lives | Note |
|---|---|---|---|
| `IRunOnceSummary.deliveriesFailed` | **new** | `i-run-once-summary.ts`; `serve` body, Lambda and Workers summaries | count of failed deliveries (task 1223) |
| `IMonitorExplanation.failedDeliveries` | **new** | `i-monitor-explanation.ts` (`monitor explain`) | list of failed deliveries (task 1223) |
| `failureCause` on `IDeliveryOutcome` / `IDeliveryResult`, `DeliveryFailureCause.secretMissing` | **new** | `delivery-failure-cause.enum.ts`, `delivery-diagnostics.function.ts` | decides `AlertSecretMissing` against `AlertDeliveryFailed` (feat fix 2, R48) |
| `IRunOnceSummary.heartbeat` | **new** | `i-run-once-summary.ts` | `HeartbeatStatus` values as planned |
| `lastClaimSeq` in a check's state and in the history summary | **changed** (appendix §A.4 `openClaim` → `lastClaimSeq`) | `i-monitor-check-state.ts` | R49: the newest claim seen; open or closed from its parity. Appendix §A.4 was amended in task 1260 part 2 |
| `DeliveryStatus` `sent`, `failed`, `notSent`, `deduplicated` | as planned | `delivery-status.enum.ts` | |
| `AlertChannelKind` `slack`, `email`, `pagerduty`, `webhook` | as planned | `alert-channel-kind.enum.ts` | |
| run report check result `description`, `schedule`, `alerts` (optional) | **new** (R35) | run report schema | additive, for the check page facts |
| `heartbeat` in the history record | not filled | | stays `null` (R45: the ping runs after the history write) |

### 1.3 Diagnostic codes

All 13 codes of v1 §5 exist in `packages/diagnostics/src/constants/stainlex-diagnostics.constant.ts`, **as planned**
by name. Two differ in behaviour from the appendix §E table:

| Code | Mark | Note |
|---|---|---|
| `Monitor/CheckUnconverted` | **changed** (severity Info → Note) | the catalogue allows `note` only; appendix §E still says Info (task 1201) |
| `Monitor/HistoryUnreadable` | as planned, wider | also raised in the run path when a run cannot read its own summary (R19) |
| `Monitor/AlertSecretMissing`, `Monitor/AlertDeliveryFailed` | as planned | raised once per failed delivery in `completeRun` (feat fix 2, R48); a `notSent` delivery raises neither |
| `Monitor/QuorumUnavailable` | as planned, wider | also when the quorum phase exceeds `quorumSettleTimeoutMs` (10 s, R49) |
| invalid `--location` | no new code | `DomainException` `invalidLocation`, exit 2, the usage-error pattern of `unknownCheck` (R9) |

## 2. Internal code names (v1 §6) and additions

All of v1 §6 exist unchanged except where marked. Confirmation on this half costs only a refactor.

| Name | Mark | Where it lives |
|---|---|---|
| `IAlertChannel`, `.alert-channel.ts`, `IMailTransport`, `IRunHistoryStore`, `IAlertClaimStore`, `IAlertEvent`, `IDeliveryResult`, `IDeliveryOutcome`, `DeliveryStatus`, `AlertChannelKind`, `IRunHistoryRecord`, `IRunHistorySummary`, `IRunFailureDetail`, `IMonitorConditionConfig`, `IConditionEvidence`, `IUnconvertedStep`, `IUnconvertedSetting`, `RunHistoryService`, `HeartbeatService`, `QuorumService`, `DashboardModelService`, `HtmlDashboardService`, `RefusingMailTransport`, `historyLatencyBucketBoundsMs`, `historyRecentKept` | as planned | `packages/monitor/src` |
| `NodemailerMailTransport` | **changed** (core → `packages/monitor-runners`, with the `nodemailer` dependency) | `monitor-runners/src/services/nodemailer.mail-transport.ts` (R31) |
| `HeartbeatService.pingHeartbeat` | as planned (v1's suggested verb-first method) | `heartbeat.service.ts` |
| `IAlertChannel.planEvents`, `IAlertChannel.destination` | **new** (R28) | beyond appendix §A.1's `deliver` and `kind` |
| `IAlertScope`, `IAlertRoute`, `IAlertSendContext`, `IRunDeliveries`, `AlertEventKind`, `createAlertChannel`, `alert-channel.wiring.ts`, `alertPostSpacingMs`, `alertProviderNames`, `notSentReasons.channelUnavailable` | **new** | task 1204 |
| `IMailMessage`, `IMailSendOutcome` (with `permanent`) | **new** (R31) | `monitor/src/interfaces` |
| `WebhookAlertChannel`, `WebhookEventType`, `IWebhookEventBody`, `IWebhookCheckData`, `IWebhookEventData`, `IWebhookCredentials`, `WebhookEventBodyService`, `toWebhookOutcome`, `isWebhookSecret`, `webhookRunCheckKey` | **new** | task 1222b |
| `PagerDutySeverity`, `IMonitorEmailChannelConfig`, `IMonitorPagerDutyChannelConfig`, `IMonitorWebhookChannelConfig`, `ISettingsSecretSite`, `settingsFileSchema` | **new** | task 1202 |
| `stalledChannels` (per-run channel breaker in `NotificationService`) | **new** (R34) | task 1221b |
| `deliverGuarded` | **new** | task 1223 |
| `IHeartbeatScope`, `recordHeartbeat`, `isImpaired`, `pingQuietPass`, `IMonitorRunListener.onHeartbeatFailed`, `reportHeartbeatFailure`, `heartbeatFailedCode`, `heartbeatNoFailUrlReason` | **new** | task 1230 |
| `RunHistorySummaryService`, `IRunHistorySource`, `IRunHistoryScope`, `IRunHistoryResult`, `IRunHistoryDay`, `IRunHistoryLastFailure`, `IRunHistoryCheckFailure`, `IRunHistorySummaryRead`, `IRunHistoryDelivery`, `historyDeliveryKept`, `createRunHistoryStore`, `mapToRecord`, `mapToFailureDetails`, `foldRecordIntoSummary`, `readLatencyPercentile` | **new** | tasks 1210, 1215 |
| `MonitorHistoryInvalidException` / `invalidHistory`, `requireRunHistoryLocation`, `isS3HistoryLocation`, `IRunHistoryStoreSources`, `IWorkersBuckets`, `workersHistoryLocation`, `workersD1HistoryLocation`, `monitorHistoryHelp`, `resolveMonitorHistory` | **new** | task 1213 |
| `MonitorDashboardService`, `HtmlDashboardCheckService`, `HtmlDashboardChartService`, `dashboard-text.function.ts`, `IDashboard*`, `IMonitorDashboardRequest.outputPrefix` and `includesExcerpts`, `dashboardFailureDetailKept`, `htmlDashboardStyle`, `readDashboardClaims`, `applyDashboardClaims`, `IDashboardCheck.claims` | **new** | tasks 1215, 1251 |
| `MonitorDashboardNeedsHistoryException` | **new** | `apps/cli/src/exceptions/monitor-dashboard-needs-history.exception.ts` (task 1216) |
| `monitorThemeStyle`, `monitorTheme*Tokens`, `monitorThemeFonts`, `HtmlMarkupService`, `HtmlCheckSectionService`, `IMonitorThemeFont`, `IHtmlStatusMark` | **new** | tasks 1217, 1218 (fonts per R7, OFL notice per R22) |
| quorum: `QuorumAlertRole` (`alone`, `owned`, `held`, `opened`, `resolved`, `deduplicated`), `QuorumDecision`, `QuorumClaimService`, `QuorumAlertScopeService`, `IQuorumCheckVerdict`, `IQuorumOutcome`, `IQuorumTally`, `IQuorumRule`, `IQuorumClaimScope`, `IQuorumProgress`, `HoldingTimer`, `quorumSettleTimeoutMs`, `quorumUnavailableCode`, `quorumClaimConcurrency` | **new** | tasks 1251, 1252. `owned` is the role of the location that won the claim and keeps the delivery retries (R49) |
| claims: `IAlertClaim`, `AlertClaimKind`, `ClaimCreateOutcome`, `readClaims` (port and D1 statement, **changed** from `readLatestClaim`), `latestClaim`, `alertClaimsKept` (10), `alertClaimSeqDigits`, `toClaimsPrefix`, `toOpenClaim`, `selectKeysBeyondKept`, `holdResolvesOpen`, `IRunHistorySource.lastClaimSeqs` (**changed** from `openClaims`), `ID1ClaimRow` | mixed | tasks 1251, 1252 |
| `ILoadedStepGuard`, `useVariablesInBlock` | **new** | `monitor/src/interfaces/i-loaded-step-guard.ts`, `check-run.service.ts` (task 1241; accepted R17, name confirmed 2026-12-22) |
| `RunscopeMarkerService`, `ImportSource`, `isUnconverted` | **new** | task 1243 |
| `LazyAwsSdkS3ObjectClient`, `readS3ClientConfig` | **new** | tasks 1213, 1250 (lazy load, R39) |

## 3. Questions for the maintainer

1. `--out` or `--output` for `monitor dashboard` (v1 recommended `--output`; the confirmation kept `--out`)? Answered 2026-12-22: `--out`.
2. Keep `d1://STAINLEX_MONITOR_DB`, and the `STAINLEX_MONITOR_S3_*` key pair? Both are decided in the ledger (R37, R41). Answered 2026-12-22: kept.
3. `_stainlex_monitor_summary_chunk` as a second D1 table, or another summary layout? Answered 2026-12-22: kept as built.
4. Should `heartbeat` be added to the history record (it is `null` today, R45)? It would need the ping to run before the history write, and then `HistoryUnwritable` could not choose `failUrl`. Open.
5. Rename anything in section 2 now, while it costs only a refactor. Answered 2026-12-22: no rename.
