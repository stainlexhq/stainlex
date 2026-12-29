---
title: stainlex monitor run
description: "Run the checks once, post to Slack and write the state file."
order: 6
group: Monitor
---

# stainlex monitor run

<!-- generated:start -->
Run the checks once, post the result to Slack, and write the state file and an HTML report. The exit code says whether every check passed, so a CI job can act on it.

**Usage**

```sh
stainlex monitor run [names...] [flags]
```

**Arguments**

- `names`: the checks to run (default: every check)

**Flags**

- `--dir <dir>`

  the directory of the check files (default: `monitors`)

- `--state <file>`

  the file that keeps each check's last status and run time between runs (default: `.stainlex/monitor-state.json`)

- `--due`

  run only the checks whose schedule is due

- `--environment <name>`

  the environment to run in (default: each check's own)

- `--label <text>`

  the label the report and the Slack header carry

- `--location <id>`

  where this run reports it ran, 1 to 32 lower-case letters, digits or hyphens (default: STAINLEX_MONITOR_LOCATION, else default)

- `--history <dir|s3://bucket/prefix|gs://bucket/prefix>`

  where the run history is kept: a directory, s3://bucket[/prefix] or gs://bucket[/prefix] (default: STAINLEX_MONITOR_HISTORY, else none)

- `--dashboard <prefix>`

  rewrite the dashboard site under this directory or store prefix after each run; it reads the run history, so it needs one (default: STAINLEX_MONITOR_DASHBOARD, else none)

- `--no-excerpts`

  leave response excerpts out of the dashboard that --dashboard rebuilds

- `--concurrency <n>`

  the most checks one run executes at once, a whole number from 1; each check holds a socket, so lower it on a small runner (default: `16`)

- `--runner-interval <duration>`

  the CI runner's interval, a whole number and one of s, m, h or d, such as 15m

- `--no-notify`

  send nothing on any alert channel (Slack, email, PagerDuty or webhook)

- `--report-file <file>`

  the self-contained HTML run report (default: `.stainlex/monitor-report.html`)

- `--no-report-file`

  do not write the HTML run report

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because a check file can send any environment variable to any address. Run it in a terminal or in CI.
<!-- generated:end -->

## Rules

- Takes check names as `[names...]`. With none, it runs every check. An unknown name is a usage error: `error: No check named nosuch (known: health, orders).`
- Requires `--dir` to name an existing directory. Otherwise it is a usage error.
- Requires `--runner-interval` to be a whole number and one of `s`, `m`, `h` or `d`, for example `15m`.
- `--concurrency` is the most checks one run executes at once, a whole number from 1, and 16 when not given. A value below 1 or not a whole number is a usage error (exit 2) and nothing runs. Each running check holds a socket and its response in memory, so on a small runner, such as a 1 vCPU CI job, lower it: `--concurrency 4` is the old limit. The limit is per run, so it is also the most sockets one daemon pass or one `POST /run` call opens at once. A run takes about the number of checks divided by `--concurrency`, rounded up, times the slowest check: 100 checks that each hang for 30 s take 3.5 minutes at 16 and 12.5 minutes at 4.
- `--due` runs only the checks whose schedule is due. A check with no `schedule` is never due, so it runs none.
- `--environment` overrides each check's own environment. A name that is not in `environments.yml` or the SDK model skips the check with a `Monitor/EnvironmentUnknown` error.
- `--no-notify` sends nothing on any alert channel: Slack, email, PagerDuty or webhook.
- `--location` names where the run reports it ran. It is 1 to 32 lower-case letters, digits or hyphens, starting with a letter or digit. A value outside that pattern, from the flag or from `STAINLEX_MONITOR_LOCATION`, is a usage error (exit 2) and nothing runs. The flag wins over the variable; with neither it is `default`.
- `--history` keeps the run in a run history: a directory, `s3://<bucket>[/<prefix>]` or `gs://<bucket>[/<prefix>]`. `STAINLEX_MONITOR_HISTORY` takes the same value and the flag wins. Any other value is a usage error (exit 2). With neither, no history is written. History fails open: a write that fails raises a Warning (`Monitor/HistoryUnwritable`, `Monitor/HistoryConflict` or `Monitor/HistoryUnreadable`) and never fails the run. See [Keep API monitor run history](../guides/monitor-history-and-dashboard.md).
- `--dashboard <prefix>` rewrites the dashboard site under a directory or store prefix after each run, from the history just written. `STAINLEX_MONITOR_DASHBOARD` takes the same value and the flag wins. It needs a history: with `--dashboard` and no `--history` (or `STAINLEX_MONITOR_HISTORY`) the command is a usage error (exit 2) and nothing runs. A page that cannot be written is the Warning `Monitor/DashboardUnwritable` and never fails the run. `--no-excerpts` leaves response excerpts out of that dashboard. See [Keep API monitor run history](../guides/monitor-history-and-dashboard.md#rewrite-the-dashboard-after-every-run).
- When `monitors/config.yml` sets a `heartbeat`, the run sends one `GET` to its `url` after the state, history and report are written, or to its `failUrl` when the monitor itself is impaired (a failed delivery, a `Monitor/*` Error or an unwritable history). A failed ping is the Warning `Monitor/HeartbeatFailed` and never changes the exit code. See [Watch the monitor with a heartbeat](../guides/monitor-heartbeat.md).
- When `config.yml` sets `quorum.minFailingLocations` above 1, the locations that share the history alert once, and a store fault makes a location alert alone with `Monitor/QuorumUnavailable`, a Warning. See [Run checks from several locations](../guides/monitor-locations.md).
- `--no-report-file` writes no HTML report. `--report-file` names the file; the default is `.stainlex/monitor-report.html`.
- Writes the state file named by `--state`; the default is `.stainlex/monitor-state.json`.
- Posts to Slack when a check has a `slack.webhook` that is exactly one `{{env.NAME}}` reference. A check can also route to the channels of `monitors/config.yml` (Slack, email, PagerDuty and signed webhook) with `alerts:`, or by a channel's `default: true`. See [Send API monitor alerts](../guides/monitor-alert-channels.md).
- The only command that accepts `--format junit`. `--format jsonl` is refused.
- The first SIGINT or SIGTERM sends nothing and writes no file. A run longer than 15 seconds has stored its finished checks by then, and the next run sends the alerts they call for.

## The HTML report

The report is one self-contained file in the stainlex theme. Its styles and the Host Grotesk and Martian Mono fonts (SIL Open Font License 1.1) are inline, and it has no script, so it opens from a file, a bucket download or any static host and requests nothing. It follows the reader's light or dark setting.

- The top of the page gives the verdict, the label, when the run started and finished, the runner, the environment, the check counts, the Slack message counts and the result.
- A table lists every check with its status, its attempts, its steps passed and its duration, and links to the check's section.
- Each check's section shows one card per step of its last attempt: the request's method and URL, the response's status, time and size, every assertion with its expected and actual value, the names of the variables it extracted (never their values), its scripts and its log lines. A failed step also shows the start of its response body. A passed check's steps are folded; a failed or skipped check's are open.
- The Slack messages, the deliveries of every alert channel and the diagnostics close the page.

Every value is redacted the same way as in the JSON report: a secret shows as its `{{env.NAME}}` reference.

## Examples

Run two checks. `health` passes and `orders` fails:

```sh
$ stainlex monitor run
PASS health (21 ms)
FAIL orders (22 ms)
  orders failed at step 1 of 1: GET http://127.0.0.1:4599/orders (attempt 1 of 1)
  • status equals 200: expected equals 200, got 500
  • Response: 500 in 16 ms
    {"error":"database unavailable"}
1 of 2 checks passed, 1 failed, 0 skipped; Slack: 0 sent, 0 failed
```

Print JUnit XML for a CI test report:

```sh
$ stainlex monitor run --format junit
<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="monitor" tests="2" failures="1" time="0.049">
  <testsuite name="health" tests="1" failures="0" skipped="0" time="0.024">
    <testcase name="1. GET http://127.0.0.1:4599/health" classname="health" time="0.021"/>
  </testsuite>
  <testsuite name="orders" tests="1" failures="1" skipped="0" time="0.025">
    <testcase name="1. GET http://127.0.0.1:4599/orders" classname="orders" time="0.019">
      <failure message="status equals 200: expected equals 200, got 500" type="assertion">status equals 200: expected equals 200, got 500
Response: 500 in 19 ms
{&quot;error&quot;:&quot;database unavailable&quot;}</failure>
    </testcase>
  </testsuite>
</testsuites>
```

Run one check and print the report as JSON:

```sh
$ stainlex monitor run health --format json
{
  "schemaVersion": 1,
  "label": "monitor",
  "startedAt": "2026-12-14T10:44:27.486Z",
  "finishedAt": "2026-12-14T10:44:27.514Z",
  "isFailing": false,
  "checks": [ { "name": "health", "file": "monitors/health.monitor.yml", "status": "passed", "attempts": 1, "maxAttempts": 1, "durationMs": 14.9, "steps": […], "recovered": false, "missedRuns": 0, "overlapSkipped": 0 } ],
  "notifications": [],
  "diagnostics": []
}
```

Name a check directory that does not exist:

```sh
$ stainlex monitor run --dir nothere
error: No checks directory at nothere. Create it, or name another with --dir.
```

It exits 2.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every check passed, or was skipped by its schedule. |
| 1 | A check failed, an alert message (Slack, email, PagerDuty or webhook) was not delivered, or a `Monitor/*` error was raised. Each failed delivery also writes one line to stderr naming the channel, kind, status and reason. |
| 2 | Invalid usage: an unknown check name, a bad `--runner-interval`, or a missing check directory. |
| 3 | An internal fault in stainlex. |
| 130, 143 | Interrupted by SIGINT or SIGTERM. |

## JSON output

`--format json` prints the run report, with `schemaVersion: 1`. Its schema is the one [`monitor schema`](monitor-schema.md) prints for a report. [`monitor explain`](monitor-explain.md) reads this report.

The report also carries these optional fields, all additive: `runId` (a sortable id of the run) and `location` at the top; `deliveries[]` with one entry per alert message (`channel`, `kind`, `event`, `checks`, `status` of `sent`, `failed`, `notSent` or `deduplicated`, `attempts`, `httpStatus`, a redacted `reason`); on a check, its `description`, `schedule` and `alerts`; on a condition block's step, `condition` (`left`, `right`, `is`, `isMet`); and on an importer marker step, `isUnconverted`. `notifications[]` keeps its meaning: the Slack results only.

## See also

- [`monitor explain`](monitor-explain.md)
- [`monitor daemon`](monitor-daemon.md)
- [`monitor init`](monitor-init.md)
- [`monitor schema`](monitor-schema.md)
- [`monitor dashboard`](monitor-dashboard.md)
- [Keep API monitor run history and write a dashboard](../guides/monitor-history-and-dashboard.md)
- [Send API monitor alerts to Slack, email, PagerDuty and webhooks](../guides/monitor-alert-channels.md)
- [Skip API monitor steps with conditions](../guides/monitor-conditions.md)
- [API monitoring CLI quickstart](../quickstarts/monitor.md)
- [stainlex monitor, a guide for AI agents](../../agents/monitor.md)
