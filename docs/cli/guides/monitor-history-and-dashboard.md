---
title: Keep API monitor run history and write a dashboard
description: "Keep the history of stainlex monitor runs in a folder, S3, Cloud Storage, R2 or D1, then write a static dashboard with uptime, latency and failures. No account needed."
order: 8
group: Monitor guides
---

# Keep API monitor run history and write a dashboard

`stainlex monitor run` prints one result and forgets it. With a run history, every run is kept in a store you own, and `stainlex monitor dashboard` turns it into a static site: one row per check with its uptime, its latency and its last failure, and a page for each check. This guide covers where the history goes, what it holds, and how to read and publish the dashboard.

History is opt-in. Without `--history` (or `STAINLEX_MONITOR_HISTORY`), a run writes exactly what it wrote before. Nothing is sent to any host you did not name: history is written to the folder or bucket you give, and the dashboard is written to the folder you give.

## What a run keeps

With a history set, each run writes five kinds of object, all redacted the way the run report is (a secret shows as its `{{env.NAME}}` reference):

| Object | Written | Holds |
|---|---|---|
| Run record | every run; no other run can rewrite it | the run's id, location, label, times, result, the alert deliveries, the codes of its diagnostics, and per check its status, attempts, duration and, for a failed check, the failing step and a one-line summary of at most 300 characters. No response excerpt. |
| Failure detail | for each failed check, create-only | the check's full redacted result: every step, assertion and response excerpt, as `--format json` prints it. |
| Summary | every run, replaced | one per location: per check the newest 50 results, the last failure, and the newest 10 alert deliveries. It does not grow with the days kept: about 680 KB for 100 checks. |
| Daily file | every run, replaced | one per location and UTC day: per check how many runs passed, failed, were skipped and were missed, and a latency histogram. A run counts on the day it started, once, however often it writes. About 12 KB for 100 checks. |
| Status feed | every run, replaced | one per location, for a status page to read: per check whether it is passing, failing, slow, skipped or not run, since when, and one letter for each of its newest 10 runs; the newest 500 outages with their start and end; and the names of the hosts the checks called. |

A run longer than 15 seconds writes all of them every 15 seconds, as far as its checks have got, and each write replaces the one before it. So a run that dies keeps the checks it had finished, its record and its feed say `"isRunFinished": false`, and no check is counted twice. A run shorter than that writes once, at its end.

**The status feed is private.** It names your checks and your hosts, so never put a history in a bucket the public can read. It holds host names only: no path, no query, no port, and no host name that came from a `{{env.NAME}}` value. A check is `slow` when only its response-time assertions failed. In the ten letters `p` is passed, `f` failed, `s` slow, `k` skipped and `n` not run. `nextRunBy` is the latest time by which the next run is due, by the schedules of the checks: a status page calls the monitor silent only after that, so a cron that rests at night raises nothing. The feed of 100 checks is under 25 KB, and each outage it lists adds about 140 bytes.

The dashboard reads the summaries, the daily files of the days it shows and, for each failed check, its newest failure details. It never lists every record, so a dashboard stays quick as the history grows.

History fails open. A record, failure detail, summary, daily file or status feed that cannot be written raises a Warning (`Monitor/HistoryUnwritable`, or `Monitor/HistoryConflict` when the summary changed between the run reading and writing it) and the run goes on: history never fails a run and never holds back an alert. A summary, a daily file or a feed that cannot be read raises `Monitor/HistoryUnreadable`. The design is [M17 design §4.4 and §4.5](../../../wiki/07-implementation/phase-3/m17-monitor-gaps-design-v1.md).

## Choose a store

`--history` takes the place; `STAINLEX_MONITOR_HISTORY` takes the same value when the flag is absent, and the flag wins. Any other form exits 2 with `The history location is not usable`, so a mistyped URL never becomes a folder of that name.

| Store | `--history` / `STAINLEX_MONITOR_HISTORY` | Where it runs |
|---|---|---|
| A folder | `./history` (any path that is not a URL) | `monitor run`, `daemon`, `serve` |
| Amazon S3 | `s3://<bucket>[/<prefix>]` | `monitor run`, `daemon`, `serve`, AWS Lambda |
| Google Cloud Storage | `gs://<bucket>[/<prefix>]` | `monitor run`, `daemon`, `serve`, Cloud Run |
| Cloudflare R2 | bind the bucket as `STAINLEX_MONITOR_HISTORY_BUCKET` | Cloudflare Workers |
| Cloudflare D1 | `STAINLEX_MONITOR_HISTORY=d1://STAINLEX_MONITOR_DB` | Cloudflare Workers |

Notes by store:

- **A folder** keeps the objects under `<folder>/history/`. It survives only where the disk does, so on GitHub Actions it must be saved somewhere else: `actions/cache` can be evicted and is not a place to keep history. Use a bucket.
- **S3** needs the credentials your environment already gives the AWS SDK. The summary is replaced with a conditional write (`If-Match`), so two writers never overwrite each other silently. The Lambda template keeps history under `history/` in its own bucket when you uncomment `STAINLEX_MONITOR_HISTORY`, and offers a commented statement for a bucket of its own that allows read, write, list and delete under one prefix and nothing more. On Lambda only an `s3://` value is accepted.
- **Cloud Storage** replaces the summary with a generation precondition. The Cloud Run template offers the commented `STAINLEX_MONITOR_HISTORY` value and a grant for a bucket of its own.
- **R2 and D1** are the two stores a Worker can reach. Set one, not both: a Worker with the R2 binding and `STAINLEX_MONITOR_HISTORY` fails at start naming the variables. The wrangler template has both commented out. D1 keeps the same content in tables named `_stainlex_monitor_run`, `_stainlex_monitor_failure`, `_stainlex_monitor_summary`, `_stainlex_monitor_summary_chunk` and `_stainlex_monitor_day`, created by the history part of `monitor-d1-schema.sql`. The summary is stored in chunks of at most 90,000 bytes and committed by one conditional update, so a write that fails midway is never read.
- **D1 needs one table made by hand if the database is older than the daily files, and keeps no status feed.** Both are in [What changes when you upgrade](#what-changes-when-you-upgrade). Everything else in this guide works with D1, the dashboard and the quorum included.

The keys, the same in a folder and an object store (D1 holds the same content in rows, without the feed), are:

```text
history/runs/<location>/<yyyy-mm-dd>/<startedAt>-<runId>.json
history/failures/<location>/<check>/<startedAt>-<runId>.json
history/summary/<location>.json
history/days/<location>/<yyyy-mm-dd>.json
history/feed/<location>.json
```

`<startedAt>` has its `:` written as `-`, so a key is a valid file name everywhere. The layout is the one in [M17 appendix §C.1 and §C.2](../../../wiki/07-implementation/phase-3/m17-monitor-gaps-design-appendix-v1.md).

## Retention

History does not grow forever. The first run of each UTC day at a location prunes that location's old history, once a day, when the summary it read was last written on an earlier day or is missing. A summary that could not be reached says nothing about the day, so nothing is pruned then.

- **Run records** of UTC days older than `history.keepDays` are deleted: the oldest day kept is `keepDays - 1` days before today, today included. The default is 30; the range is 1 to 400.
- **Daily files** are kept 400 days, today included, whatever `keepDays` says, so the figures outlive the records.
- **Failure details** beyond the newest `history.failureDetailKept` per check are deleted. The default is 100; 0 keeps none, and the range is 0 to 1000.
- The **summary** and the **status feed** are never deleted, and a location prunes only its own keys.

A prune that fails raises `Monitor/HistoryUnwritable` as a Warning and the run goes on. Pruning works on every store, a folder and D1 included, so you need no bucket rule. A bucket lifecycle rule that expires old objects is an optional extra of your own, not something stainlex relies on or sets: if you add one, keep it longer than `keepDays`, and longer than 400 days for `history/days/`, so it never takes what stainlex still keeps.

## Locations

A run reports where it ran as a location: `--location <id>`, else `STAINLEX_MONITOR_LOCATION`, else `default`. An id is 1 to 32 lower-case letters, digits or hyphens, starting with a letter or digit; any other value exits 2 before anything runs.

Each location keeps its own summary, so two locations that share one history store never write the same key: record keys carry the location and the run id, and a location replaces only its own summary and daily files. Two runs of the same location must not overlap, which the runners already guarantee (the CLI's single process, the daemon's single flight, the GitHub `concurrency` group, Lambda's reserved concurrency of 1, the D1 lease and Cloud Run's single instance).

The report and the Slack card name the location when it is not `default`.

Several locations share one store and can alert once, through a quorum. That is a guide of its own: [Run checks from several locations and alert once](monitor-locations.md).

## Settings in `config.yml`

The optional file `monitors/config.yml` (beside the check files) takes a `history` block:

```yaml
history:
  keepDays: 30            # 1 to 400; whole UTC days of run records, and of the dashboard (default 30)
  failureDetailKept: 100  # 0 to 1000; failure details kept per check and location (default 100)
```

`stainlex monitor schema --settings` prints the schema of the whole file for your editor. `keepDays` is also how many days the dashboard shows, so it bounds what 30 d uptime and the daily bars can show. The daily files are kept 400 days whatever it says, so a larger value shows older days again.

## What changes when you upgrade

From stainlex 0.4.3 you change nothing in your checks, your channels or your history. The upgrade alarms nobody: exit codes, alerts and the [heartbeat](monitor-heartbeat.md) stay as they were. What a D1 history still lacks is a Note, `Monitor/UpgradeStepNeeded`, once a UTC day.

**What is new**

- A run executes 16 checks at once, not 4. On Workers it stays 4. `--concurrency <n>` sets it on `run`, `daemon` and `serve`.
- A run on Lambda or Cloud Run stops starting checks after 185 seconds, and on Workers after 13 minutes and 5 seconds. A check it did not reach is `notRun`: no failure, no recovery, no alert.
- A run longer than 15 seconds stores its finished checks every 15 seconds, so a run that dies keeps what it had learned.
- The state keeps the start and end of each check's newest 500 outages.
- Daily figures are in files of their own, and the status feed is a new file, as described above.

**What to do**

- Folder, S3, Cloud Storage and R2: nothing. The first runs move the days the summary held into daily files, the day of the run and at most 10 older days a run, so 30 days take three runs. A run that stops halfway leaves nothing counted twice or lost, and the dashboard shows the same figures all the while.
- D1: create the table of the daily files once, where `stainlex-monitor` is the `database_name` in `wrangler.toml`. Until you do, the daily figures stay in the summary, as before, and nothing is lost.

  ```sh
  npx wrangler d1 execute stainlex-monitor --remote --command "CREATE TABLE IF NOT EXISTS _stainlex_monitor_day (location TEXT NOT NULL, day TEXT NOT NULL, groupIndex INTEGER NOT NULL, document TEXT NOT NULL, PRIMARY KEY (location, day, groupIndex));"
  ```

- D1 keeps no status feed. To have one, remove `STAINLEX_MONITOR_HISTORY` and bind an R2 bucket as `STAINLEX_MONITOR_HISTORY_BUCKET`. Runs recorded in D1 stay there and are not copied.
- On a small runner, such as a 1 vCPU CI job, lower the sockets with `--concurrency 4`, the old limit.

**What costs more.** Each write of a run now also writes the daily file and the status feed, and a run longer than 15 seconds writes up to 12 times. The sums are in the [costs section of the off-production guide](../../agents/monitor-off-production-cloud.md#3-costs). The first three runs add at most 10 reads and 10 writes each.

**If you go back to 0.4.x, its dashboard shows no uptime until you upgrade again.** An older stainlex still reads the new history and alerts as before, and it neither changes nor deletes the daily files. It does not know them, so its dashboard has no uptime, latency or daily bars but those of the runs it adds itself. Nothing is lost: when you upgrade again, the older days are back and those runs are counted with them.

## Write the dashboard

```sh
stainlex monitor dashboard --history ./history --out ./site
```

`--history` is a store in any form above except the Workers bindings, and the command is read-only against it. Repeat `--history` for histories kept in different stores. A history that several locations share needs it once: the dashboard lists every location's summary it holds. `--out` is a folder, or a `gs://` prefix. Add `--no-excerpts` to leave response excerpts out of the failure details.

```sh
$ stainlex monitor dashboard --history ./history --out ./site
Wrote ./site/index.html
Wrote ./site/checks/booking-lifecycle.html
Wrote ./site/checks/posts-contract.html
```

### What the pages show

- **The index** lists failing checks first, then the rest by name. Each row gives the newest status, a strip of the newest runs per location, one uptime figure for 24 h, 7 d and 30 d, the p95 and the last failure.
- **A check page** gives the status, uptime, p50 and p95 per location, one bar per day, the p95 per day, the newest failures with their step, failed assertion and response excerpt, and the alerts sent: the deliveries of each alerting run, newest 10 per location.

How the figures are counted:

- **One figure across locations.** Uptime is counted over every location's runs together, not per location, so a check run from three places has one 7 d figure. The status strip, p50 and p95 stay per location.
- **By UTC day.** Uptime is counted by UTC day, ending with the day of the newest run in the history. 24 h is that day; 7 d and 30 d are the newest 7 and 30 days. A skipped run counts against uptime, because it fails the run. A missed run did not run, so it is not counted.
- **Approximate latency.** p50 and p95 are the bound of the latency bucket the percentile reaches (powers of two from 16 ms to 262,144 ms), so each is an upper bound, never an exact value.
- **"Failing since"** names a time only when the failure began within the 50 runs the summary keeps. A longer failure reads "for at least the last 50 runs".
- **Stable output.** The same history writes the same bytes. "Updated" is when the newest recorded run finished, not when the dashboard was written.

An empty history writes an index that says no runs are recorded; that is not an error. A summary that cannot be read is shown as unavailable with a `Monitor/HistoryUnreadable` warning, and the other locations still show. A page that cannot be written raises `Monitor/DashboardUnwritable` and the command exits 1. The command's [reference page](../commands/monitor-dashboard.md) lists the exit codes.

## Rewrite the dashboard after every run

`monitor run`, `monitor daemon` and `monitor serve` can rewrite the site themselves, from the history they just wrote:

```sh
stainlex monitor run --history ./history --dashboard ./site
```

`--dashboard <prefix>` (or `STAINLEX_MONITOR_DASHBOARD`; the flag wins) is a folder or a store prefix; on AWS Lambda, Cloudflare Workers and Cloud Run the variable is how the runner is told. Add `--no-excerpts` to leave response excerpts out; on AWS Lambda and Cloudflare Workers set `STAINLEX_MONITOR_NO_EXCERPTS=true` instead (unset, empty or `false` keeps them; any other value stops the run before it starts). A dashboard is built from the history, so `--dashboard` without a history (`--history` or `STAINLEX_MONITOR_HISTORY`) is a usage error that exits 2 before anything runs: `A dashboard is built from the run history: give --history (or STAINLEX_MONITOR_HISTORY) with --dashboard (or STAINLEX_MONITOR_DASHBOARD).`

The rewrite happens after the history is written and never changes the run: a page that cannot be written is the Warning `Monitor/DashboardUnwritable`, not a failure. It reads the summaries and the daily files of up to `keepDays` days again on every run and writes every page, so at a scale of 100 checks on one-minute schedules and several locations it is a lot of reads and writes per run. Use it from one location, or on a less frequent schedule, and run `monitor dashboard` on a timer for the rest (M17 design 2 §9.3).

### Publishing the site

Each page is self-contained: its data, styles and fonts are inline, it has no script and it requests nothing, so it opens from a file, from a download of a private bucket, or from any static host you choose. stainlex does not host it and has no default host.

The pages hold what the history holds. Secrets were removed when each run was recorded, but publishing the site still publishes your endpoints, failure text and response excerpts. Use `--no-excerpts` (or `STAINLEX_MONITOR_NO_EXCERPTS=true` on Lambda and Workers) for a site you publish, and keep a site with excerpts where only your team can open it.

## See also

- [`monitor dashboard`](../commands/monitor-dashboard.md), [`monitor run`](../commands/monitor-run.md) and [`monitor schema`](../commands/monitor-schema.md)
- [Send monitor alerts to Slack, email, PagerDuty and webhooks](monitor-alert-channels.md)
- [`STAINLEX_MONITOR_HISTORY` and `STAINLEX_MONITOR_LOCATION`](../environment.md)
