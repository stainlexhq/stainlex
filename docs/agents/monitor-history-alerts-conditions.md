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
- Every message is in the report's `deliveries[]` (`channel`, `kind`, `event`, `checks`, `status` `sent`, `failed`,
  `notSent` or `deduplicated` (another location sent it), `attempts`, `httpStatus`, redacted `reason`). A failed delivery exits `monitor run` with 1 and writes one
  stderr line `error: delivery failed: channel <name>, kind <kind>, status failed, reason: <reason>`. `monitor serve`
  keeps 200 and counts them in `deliveriesFailed`. `--no-notify` sends nothing on any channel.

The guide is [Send API monitor alerts](../cli/guides/monitor-alert-channels.md).

Every failed delivery is also an Error diagnostic: `Monitor/AlertSecretMissing` for an unset `{{env.NAME}}` secret,
`Monitor/AlertDeliveryFailed` for every other failure. `monitor bundle` copies `config.yml`, and `monitor init` lists the
`{{env.NAME}}` of every channel and of the heartbeat as secret slots, with no value. `monitor bundle --target
cloudflare-workers` refuses an email channel (`Monitor/BundleChannelUnsupported`) and writes nothing. `monitor import
runscope` writes webhook and PagerDuty channels into a new `config.yml` (an existing one is never changed; the report
prints a block to add) with secrets read from `{{env.RUNSCOPE_...}}`; it writes no email channel, because Runscope holds
no sender, and reports the recipients as a manual item. A channel no written check routes to is skipped.

## The heartbeat

`monitors/config.yml` may set `heartbeat: { url: "{{env.NAME}}", failUrl: "{{env.NAME}}" }` (`url` required, `failUrl`
optional, each exactly one reference). After every finished run stainlex sends one `GET` (no body, 10 s, one retry on a
network error or `5xx`, `2xx` is a ping) to `url`, or to `failUrl` when the monitor is impaired: a failed delivery, a
`Monitor/*` Error or `Monitor/HistoryUnwritable`. A failing check is not an impairment. Without `failUrl` an impaired run
pings nothing. A failed ping is the Warning `Monitor/HeartbeatFailed` plus one stderr line, and never changes the exit
code. `run`, each `daemon` pass (a quiet one too), `serve`'s `POST /run` and the serverless runners ping. The URL is yours:
create the check at a heartbeat service you choose, with a period equal to the runner's interval and a grace of about two.
stainlex names no service and has no default URL. The guide is
[Watch the monitor with a heartbeat](../cli/guides/monitor-heartbeat.md).

## Several locations and the quorum

Give each runner `--location <id>` and the same `--history` store. `config.yml` `quorum: { minFailingLocations: n }` (1 to
19, default 1 = each location alerts alone) makes a location, after its run, read every location's summary, count the
fresh results (younger than twice the larger of the check's and the runner's interval), and decide per check: failing at
`n` failed, passing below `n` with one passed, else unknown (nothing done). A change is sent by the one location that
creates the next claim `history/claims/<check>/<seq>.json` create-only; the others record the delivery `deduplicated`.
It fails open: a store fault, an unreadable summary, a failed claim write, no `--history` or no answer in 10 s makes the
location alert alone and raises `Monitor/QuorumUnavailable` (Warning). A Worker's R2 binding cannot create a claim, so that
location alerts alone. The dashboard's check page has "Incidents across locations". The guide is
[Run checks from several locations](../cli/guides/monitor-locations.md).

## History and the dashboard

`--history <store>` (or `STAINLEX_MONITOR_HISTORY`; the flag wins) keeps every run: a directory, `s3://<bucket>[/<prefix>]`
or `gs://<bucket>[/<prefix>]` (on Workers an R2 binding or D1). Any other value exits 2. Without it nothing is kept.
`--location <id>` (or `STAINLEX_MONITOR_LOCATION`, default `default`; 1 to 32 lower-case letters, digits or hyphens)
names where the run ran, and each location keeps its own summary. A run writes a redacted record, a detail for each
failed check, the location's summary, its daily file `history/days/<location>/<yyyy-mm-dd>.json` (each check's passed,
failed, skipped and missed runs and latency counts, kept 400 days whatever `keepDays` says; the first runs after 0.4 move the
summary's days there, 10 a run; a D1 database without the table `_stainlex_monitor_day` keeps them in the summary, and the
Note `Monitor/UpgradeStepNeeded` gives the command to run, once a UTC day; going back to 0.4.x shows no uptime in the
dashboard until you update again) and its status feed `history/feed/<location>.json` (each check's state, since when, its
newest ten runs, and the newest 500 outages; private, as it names checks and hosts; D1 keeps none and says so once a UTC day); a run longer than 15 seconds
replaces its own every 15 seconds. History fails open: `Monitor/HistoryUnwritable`, `Monitor/HistoryConflict`
and `Monitor/HistoryUnreadable` are Warnings and never fail a run or hold back an alert. `monitors/config.yml` may set
`history: { keepDays: 1..400, failureDetailKept: 0..1000 }`. The first run of each UTC day at a location prunes that
location's run records older than `keepDays - 1` days before today and failure details beyond the newest
`failureDetailKept` per check; a failed prune is `Monitor/HistoryUnwritable`. `--dashboard <prefix>` (or
`STAINLEX_MONITOR_DASHBOARD`) on `run`, `daemon` and `serve` rewrites the dashboard after each run; without a history it
exits 2.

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
| `Monitor/UpgradeStepNeeded` | Note | All works as before an upgrade, and something new needs a step, which the message gives. Said once a UTC day and location. It changes neither the exit code nor the heartbeat. |
| `Monitor/HistoryConflict` | Warning | The history summary changed between the run reading it and writing it. The run goes on. Run again. |
| `Monitor/HistoryUnreadable` | Warning | `monitor dashboard` or the quorum could not read a history summary. Check the store and its location. |
| `Monitor/DashboardUnwritable` | Warning | The dashboard could not be written. Make its output directory writable. |
| `Monitor/AlertChannelUnknown` | Error | A check's `alerts:` names a channel that `monitors/config.yml` does not define. Define the channel there, or fix the name. |
| `Monitor/AlertSecretMissing` | Error | A channel's `{{env.NAME}}` secret is unset, so nothing was sent. Export it, or add the CI secret. |
| `Monitor/AlertDeliveryFailed` | Error | A channel did not deliver a message, for any reason but an unset secret; the delivery's reason says why. Check the channel's address and secret, and the network. |
| `Monitor/BundleChannelUnsupported` | Error | `monitor bundle` found an email channel in a Workers bundle. Use another channel type for that bundle. |
| `Monitor/HeartbeatFailed` | Warning | A heartbeat ping failed. The run goes on. Check the heartbeat URL and the network. |
| `Monitor/QuorumUnavailable` | Warning | The quorum could not be read or claimed, so the location alerts alone. Check the history store. |
| `Monitor/StepUnconverted` | Warning | A check holds an `unconverted` step. Write that step by hand. |
| `Monitor/CheckUnconverted` | Note | A check holds an `unconverted` list. Write that check by hand. |
| `Monitor/ConditionUnresolved` | Error | A condition block's `if` names a `{{variable}}` with no value when the block is reached. The check fails at that step. Set the variable before the block. |
