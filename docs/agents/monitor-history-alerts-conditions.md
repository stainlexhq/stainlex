---
title: stainlex monitor, history, alert channels and conditions, a guide for AI agents
---
# stainlex monitor: history, alert channels and conditions

Continues [the monitor guide](monitor.md). Every command here is non-interactive, and every destination is one you
configured: stainlex has no default URL, store or recipient.

## Condition blocks

A step with `if` and `steps` runs its steps only when the comparison holds:

```yaml
- name: refund only when captured
  if: { left: "{{paymentStatus}}", is: equals, right: captured }
  steps:
    - request: { method: POST, path: "/payments/{{paymentId}}/refund" }
```

`left` and `right` are templates; `is` is an assertion operator, and `empty`, `notEmpty`, `isNull` and `isNumber` take no
`right`. `steps` holds 1 to 100 steps of any kind but another `if`, and they count toward the check's 100. The block is
decided when it is reached, with the variables then set, and again on each retry. When it does not hold the inner
steps are `skipped`, never failed, and the report's block step carries `condition` evidence (`left`, `right`, `is`,
`isMet`). An unset `{{name}}` in the condition fails the check at the block (`Monitor/ConditionUnresolved`). The guide is
[Skip API monitor steps with conditions](../cli/guides/monitor-conditions.md).

## Alert channels

`monitors/config.yml` is optional. It defines named channels, and a check picks them with `alerts: [names]`; a channel
with `default: true` serves every check that has no `alerts:`, and `alerts: []` means none of them:

```yaml
channels:
  team-slack: { slack: { webhook: "{{env.SLACK_WEBHOOK}}" }, default: true }
  oncall: { pagerduty: { routingKey: "{{env.PD_ROUTING_KEY}}", severity: error } }
  api-team-mail: { email: { smtp: "{{env.SMTP_URL}}", from: monitor@example.com, to: [api-team@example.com] } }
  incident-hook: { webhook: { url: "{{env.HOOK_URL}}", secret: "{{env.HOOK_SECRET}}" } }
```

A channel holds exactly one of `slack`, `email`, `pagerduty` or `webhook`. Every secret-bearing value must be exactly one
`{{env.NAME}}`, else `Monitor/LiteralSecret` (an Error, and the file is unused). `stainlex monitor schema --settings`
prints the schema. A check's own `slack:` route still works, and a check with both uses both. An `alerts:` name that is
not defined raises `Monitor/AlertChannelUnknown`.

- Slack and email send what the Slack card shows, one message per run. Email is plain text over SMTP with TLS required
  (`smtp://` port 587, `smtps://` port 465), and cannot be sent from Cloudflare Workers.
- PagerDuty sends a `trigger` when a check changes to failing and a `resolve` when it recovers, with `dedup_key`
  `<dedupKeyPrefix>/<check>` (prefix `stainlex` by default). Open incidents are kept in the state file
  (`openIncidents`); an undelivered event is sent again on the next run.
- A webhook gets one Standard Webhooks v1 signed JSON event per check change (`check.failed` on the first failing run,
  `check.recovered`, `check.missedRuns`) and `run.completed` under `notify: every-run`. The secret is `whsec_` and
  base64.
- A message that the provider asks to have again is retried twice, after its `Retry-After` or 30 s; over 60 s is not
  waited for. After one message on a channel ends retryable, the rest of that channel's messages this run are sent once.
- Every message is in the report's `deliveries[]` (`channel`, `kind`, `event`, `checks`, `status` `sent`, `failed` or
  `notSent`, `attempts`, `httpStatus`, redacted `reason`). A failed delivery exits `monitor run` with 1 and writes one
  stderr line `error: delivery failed: channel <name>, kind <kind>, status failed, reason: <reason>`. `monitor serve`
  keeps 200 and counts them in `deliveriesFailed`. `--no-notify` sends nothing on any channel.

The guide is [Send API monitor alerts](../cli/guides/monitor-alert-channels.md).

<!-- TODO(1260 part 2): the heartbeat, `--dashboard` on every run, channels in `monitor bundle` and `monitor init`, the importer writing channels, and several locations with quorum. -->

## History and the dashboard

`--history <store>` (or `STAINLEX_MONITOR_HISTORY`; the flag wins) keeps every run: a directory, `s3://<bucket>[/<prefix>]`
or `gs://<bucket>[/<prefix>]` (on Workers an R2 binding or D1). Any other value exits 2. Without it nothing is kept.
`--location <id>` (or `STAINLEX_MONITOR_LOCATION`, default `default`; 1 to 32 lower-case letters, digits or hyphens)
names where the run ran, and each location keeps its own summary. A run writes a redacted record, a detail for each
failed check, and the location's summary. History fails open: `Monitor/HistoryUnwritable`, `Monitor/HistoryConflict`
and `Monitor/HistoryUnreadable` are Warnings and never fail a run or hold back an alert. `monitors/config.yml` may set
`history: { keepDays: 1..400, failureDetailKept: 0..1000 }`.

```sh
stainlex monitor dashboard --history ./history --out ./site
```

writes `index.html` and `checks/<check>.html`, self-contained (no script, no request). Uptime is one figure across
locations, counted by UTC day, and p50 and p95 are latency-bucket upper bounds. `--no-excerpts` leaves response excerpts
out. Exit 1 means a page was not written (`Monitor/DashboardUnwritable`). Publishing the site publishes endpoints,
failure text and excerpts. The guide is
[Keep API monitor run history and write a dashboard](../cli/guides/monitor-history-and-dashboard.md).

A Runscope `condition` step becomes a condition block. Whatever the importer cannot convert is marked in the check file:
an `unconverted` step where a step was, or an `unconverted:` list on the check for settings, each with `from`, the
source pointer, a `reason` and an `action`, and every manual item in the report has exactly one marker. A marker step is
`skipped` and never run (`Monitor/StepUnconverted`, a Warning; `Monitor/CheckUnconverted`, a Note), and a check made only
of markers is skipped, which fails the run. Rebuild the step by hand and delete its marker.

## The Monitor diagnostics of history, alerts and conditions

Errors fail the run (exit 1); warnings are reported and the run goes on.

| Code | Severity | Meaning and fix |
|---|---|---|
| `Monitor/HistoryUnwritable` | Warning | A run record or failure detail could not be written to the history store. The run goes on. Check the store is reachable and writable. |
| `Monitor/HistoryConflict` | Warning | The history summary changed between the run reading it and writing it. The run goes on. Run again. |
| `Monitor/HistoryUnreadable` | Warning | `monitor dashboard` or the quorum could not read a history summary. Check the store and its location. |
| `Monitor/DashboardUnwritable` | Warning | The dashboard could not be written. Make its output directory writable. |
| `Monitor/AlertChannelUnknown` | Error | A check's `alerts:` names a channel that `monitors/config.yml` does not define. Define the channel there, or fix the name. |
| `Monitor/AlertSecretMissing` | Error | A channel's `{{env.NAME}}` is unset. Export it, or add the CI secret. |
| `Monitor/AlertDeliveryFailed` | Error | A channel did not accept a message after its retries. Check the channel's address and secret, and the network. |
| `Monitor/BundleChannelUnsupported` | Error | `monitor bundle` found an email channel in a Workers bundle. Use another channel type for that bundle. |
| `Monitor/HeartbeatFailed` | Warning | A heartbeat ping failed. The run goes on. Check the heartbeat URL and the network. |
| `Monitor/QuorumUnavailable` | Warning | The quorum could not be read or claimed, so the location alerts alone. Check the history store. |
| `Monitor/StepUnconverted` | Warning | A check holds an `unconverted` step. Write that step by hand. |
| `Monitor/CheckUnconverted` | Note | A check holds an `unconverted` list. Write that check by hand. |
| `Monitor/ConditionUnresolved` | Error | A condition block's `if` names a `{{variable}}` with no value when the block is reached. The check fails at that step. Set the variable before the block. |
