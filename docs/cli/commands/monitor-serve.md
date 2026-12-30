---
title: stainlex monitor serve
description: "Serve POST /run, which runs the due checks once (Cloud Run)."
order: 8
group: Monitor
---

# stainlex monitor serve

<!-- generated:start -->
Serve `POST /run`, which runs the due checks once per call. This is the entry point of the Cloud Run deployment. It listens until SIGINT or SIGTERM.

**Usage**

```sh
stainlex monitor serve [flags]
```

**Flags**

- `--dir <dir>`

  the directory of the check files (default: `monitors`)

- `--state <file|gs://bucket/object>`

  the file, or the Cloud Storage object, that keeps each check's last status and run time between runs (default: `.stainlex/monitor-state.json`)

- `--report-prefix <dir|gs://bucket/prefix>`

  where the HTML run reports are kept (default: none)

- `--port <n>`

  the port to listen on (default: PORT, else 8080)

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

- Requires `--port` to be a whole number from 0 to 65535. The port is `--port`, else the `PORT` variable, else 8080.
- Requires `--dir` to name an existing directory. Otherwise it is a usage error.
- `--concurrency` is the most checks one run executes at once, a whole number from 1, and 16 when not given. A value below 1 or not a whole number is a usage error (exit 2) and nothing runs. Each running check holds a socket and its response in memory, so on a small runner, such as a 1 vCPU CI job, lower it: `--concurrency 4` is the old limit. The limit is per run, so it is also the most sockets one daemon pass or one `POST /run` call opens at once. A run takes about the number of checks divided by `--concurrency`, rounded up, times the slowest check: 100 checks that each hang for 30 s take 3.5 minutes at 16 and 12.5 minutes at 4.
- `--state` and `--report-prefix` take a directory or file, or a `gs://` path.
- Listens on `0.0.0.0` and has no authentication of its own. Cloud Run IAM and Cloud Scheduler provide it.
- Answers `POST /run` only. Any other method or path gets 404 with an empty body.
- Runs one run at a time. A second call while one runs gets 429 and `{"error":"A run is already in flight."}`.
- Each run ends inside Cloud Run's 300 seconds: it stops its checks after 185 seconds and its alerts after 245. A check it did not reach is `notRun` in the report, which is neither a failure nor a recovery, and the answer counts it as `notRun`.
- A failed run gets 500 and `{"error":"The run failed."}`, and the reason goes to stderr.
- Reads the environment name from `STAINLEX_MONITOR_ENVIRONMENT`. It takes no environment flag.
- Sends alerts through a check's `slack.webhook` and the channels of `monitors/config.yml` (Slack, email, PagerDuty and signed webhook). There is no opt-out. Email cannot be sent from Cloudflare Workers. A failed delivery writes one line to stderr and is counted in `deliveriesFailed`. It prints nothing at startup.
- `--location` and `--history` (or `STAINLEX_MONITOR_LOCATION` and `STAINLEX_MONITOR_HISTORY`) are checked once at startup: a bad value is a usage error (exit 2). Each call then records its run in the history, which fails open. Keep a Cloud Run history in a `gs://` path: a directory does not outlive the instance. See [Keep API monitor run history](../guides/monitor-history-and-dashboard.md).

## Examples

Call it on port 4602:

```sh
$ curl -s -i http://127.0.0.1:4602/
HTTP/1.1 404 Not Found
$ curl -s -i -X POST http://127.0.0.1:4602/run
HTTP/1.1 200 OK
Content-Type: application/json
{"checks":1,"failed":0,"messagesSent":0,"deliveriesFailed":0,"isLeaseHeld":false}
```

Pass a port that does not exist:

```sh
$ stainlex monitor serve --port 99999
error: option '--port <n>' argument '99999' is invalid. Expected a whole number from 0 to 65535.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Stopped gracefully. |
| 2 | Invalid usage, such as a bad `--port` or a missing check directory. |
| 3 | An internal fault in stainlex, or the port could not be opened. |
| 130, 143 | Interrupted by SIGINT or SIGTERM. |

## JSON output

`POST /run` answers `{"checks":N,"failed":N,"messagesSent":N,"deliveriesFailed":N,"isLeaseHeld":bool}`. `deliveriesFailed` counts the alert messages, of every channel kind, that were not delivered. The status stays 200 when it is above 0, and each failed delivery writes one line to stderr. There is no published schema.

## See also

- [`monitor init`](monitor-init.md)
- [`monitor daemon`](monitor-daemon.md)
- [Send API monitor alerts to Slack, email, PagerDuty and webhooks](../guides/monitor-alert-channels.md)
- [Run your monitor off your production cloud](../../agents/monitor-off-production-cloud.md)
