---
title: stainlex monitor daemon
description: "Run every check when it is due, until interrupted."
order: 7
group: Monitor
---

# stainlex monitor daemon

<!-- generated:start -->
Run every check when it is due, in this process, until you stop it. Use it on a machine that stays on. It keeps to the schedule of each check, never overlaps two runs, and shuts down on SIGINT or SIGTERM.

**Usage**

```sh
stainlex monitor daemon [flags]
```

**Flags**

- `--dir <dir>`

  the directory of the check files (default: `monitors`)

- `--state <file>`

  the file that keeps each check's last status and run time between runs (default: `.stainlex/monitor-state.json`)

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

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it runs until it is stopped.
<!-- generated:end -->

## Rules

- Requires `--dir` to name an existing directory. Otherwise it is a usage error.
- `--concurrency` is the most checks one run executes at once, a whole number from 1, and 16 when not given. A value below 1 or not a whole number is a usage error (exit 2) and nothing runs. Each running check holds a socket and its response in memory, so on a small runner, such as a 1 vCPU CI job, lower it: `--concurrency 4` is the old limit. The limit is per run, so it is also the most sockets one daemon pass or one `POST /run` call opens at once. A run takes about the number of checks divided by `--concurrency`, rounded up, times the slowest check: 100 checks that each hang for 30 s take 3.5 minutes at 16 and 12.5 minutes at 4.
- Runs only checks that have a `schedule`. A check with no `schedule` never runs.
- Always sends alerts, through a check's `slack.webhook` and the channels of `monitors/config.yml` (Slack, email, PagerDuty and signed webhook). It has no option to turn notifications off.
- `--location` and `--history` (or `STAINLEX_MONITOR_LOCATION` and `STAINLEX_MONITOR_HISTORY`) are checked once at startup: a bad value is a usage error (exit 2). Every run is then kept in the history, which fails open. See [Keep API monitor run history](../guides/monitor-history-and-dashboard.md).
- The only monitor command that accepts `--format jsonl`. It prints one compact report per run. Any other format prints one summary line per run.
- A failed run prints one `error: <message>` line on stderr, whatever the format, and the daemon carries on.
- Writes `.stainlex/daemon-health.json`, `.stainlex/monitor-state.json` and `.stainlex/reports/`.
- Uses `HOSTNAME` or `COMPUTERNAME` as the runner label outside CI, unless you set `--label`.

## Examples

Run it for a few seconds, then stop it. The `health` check has `schedule: {every: 1m}`:

```sh
$ stainlex monitor daemon --label docs-demo
2026-12-14T10:46:06.151Z 1 of 1 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

Print one JSON report per run:

```sh
$ stainlex --format jsonl monitor daemon
{"schemaVersion":1,"label":"monitor","startedAt":"2026-12-14T10:46:13.360Z","finishedAt":"2026-12-14T10:46:13.377Z","isFailing":false,"checks":[{"name":"health",…
```

## Exit codes

| Code | Meaning |
|---|---|
| 2 | Invalid usage, such as a missing check directory. |
| 3 | An internal fault in stainlex. |
| 130, 143 | Stopped by SIGINT or SIGTERM. This is how a normal run ends. |

The daemon never exits 0 or 1 by itself. Each failed alert delivery writes one line to stderr (`error: delivery failed: channel <name>, kind <kind>, status failed, reason: <reason>`), whatever `--format` is.

## JSON output

`--format jsonl` prints one run report per line. Each line follows the run-report schema that [`monitor schema`](monitor-schema.md) prints.

## See also

- [`monitor run`](monitor-run.md)
- [`monitor serve`](monitor-serve.md)
- [`monitor dashboard`](monitor-dashboard.md)
- [Send API monitor alerts to Slack, email, PagerDuty and webhooks](../guides/monitor-alert-channels.md)
- [Run your monitor off your production cloud](../../agents/monitor-off-production-cloud.md)
- [stainlex monitor, a guide for AI agents](../../agents/monitor.md)
