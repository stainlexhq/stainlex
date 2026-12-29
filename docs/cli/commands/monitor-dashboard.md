---
title: stainlex monitor dashboard
description: "Write a static dashboard site from the run history."
order: 13
group: Monitor
---

# stainlex monitor dashboard

<!-- generated:start -->
Write a static dashboard site from the run history: an index with one row per check, and one page per check. Use it to share the history of your checks. Every page is self-contained, with its data, styles and fonts inline and no script, so it opens from a file, from a download of a private bucket, or from any static host you choose.

**Usage**

```sh
stainlex monitor dashboard [flags]
```

**Flags**

- `--history <store>`

  a run history to read, as monitor run writes it; repeat for each location or store (required)

  Required

- `--out <dir>`

  the directory or store prefix the site is written under (required)

  Required

- `--no-excerpts`

  leave response excerpts out of the failure details

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `monitor_dashboard` tool of [`stainlex mcp`](mcp.md), served with `--allow remote --toolsets monitor`.
<!-- generated:end -->

## Rules

- Reads each location's summary and daily files under every `--history`, and the newest 5 failure details of each check that failed. A `--history` value is a directory, `s3://<bucket>[/<prefix>]` or `gs://<bucket>[/<prefix>]`, as `monitor run` takes them. One store that several locations share is given once: every location's summary in it is read. The Workers R2 and D1 stores are bound inside a Worker, so the command does not read them.
- `--out` is a directory or a `gs://` prefix. The command only reads the history.
- Writes `index.html` and `checks/<check>.html` under `--out`. Each page is written whole, or not at all.
- The index lists failing checks first, then the rest by name. For each check it shows the newest status and a strip of the newest runs per location, one uptime figure over every location for 24 h, 7 d and 30 d, the p95, and the last failure.
- A check page shows the status, uptime, p50 and p95 per location, one bar per day, the p95 per day, and the newest failures, each with its step, its failed assertion and its response excerpt. It also shows the alerts sent: the deliveries of each alerting run, the newest 10 per location. A summary written before deliveries were kept has no such section.
- "Failing since" names a time only when the failure began within the 50 runs the summary keeps. A longer failure reads "for at least the last 50 runs", and so does a longer skipped streak.
- A check whose name in the summary is not a valid check name is left out, with a `Monitor/HistoryUnreadable` warning, so no page is written outside `--out`.
- Uptime is counted by UTC day, ending with the day of the newest run in the history: 24 h is that day, and 7 d and 30 d are the newest 7 and 30 days. A skipped run counts against uptime, because it fails the run. A missed run did not run, so it is not counted.
- p50 and p95 are the latency bucket the percentile reaches, so each is an upper bound.
- The same history always writes the same bytes. "Updated" is when the newest recorded run finished, not when the dashboard was written.
- An empty history writes an index saying no runs are recorded. It is not an error.
- A summary that cannot be read is shown as unavailable, with a `Monitor/HistoryUnreadable` warning. The other locations are still shown. A daily file that cannot be read is left out with the same warning.
- A page that cannot be written raises a `Monitor/DashboardUnwritable` warning, and the command exits `1`.
- The pages hold what the history holds: secrets were removed when each run was recorded. Publishing the site still publishes endpoints, failure text and response excerpts. Use `--no-excerpts` to leave the excerpts out.

## Examples

Write a dashboard from two locations' histories:

```sh
$ stainlex monitor dashboard --history ./history/default --history ./history/eu-west --out ./site
Wrote ./site/index.html
Wrote ./site/checks/booking-lifecycle.html
Wrote ./site/checks/posts-contract.html
```

Leave the response excerpts out of a dashboard you will publish:

```sh
$ stainlex monitor dashboard --history ./history --out ./public-site --no-excerpts
```

One summary cannot be read:

```sh
$ stainlex monitor dashboard --history ./history --out ./site
Wrote ./site/index.html
…
warning Monitor/HistoryUnreadable
  A run history summary could not be read, so its location is shown as unavailable: it is not valid JSON
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every page was written. A `Monitor/HistoryUnreadable` warning does not change this. |
| 1 | A page could not be written: `Monitor/DashboardUnwritable`. |
| 2 | Invalid usage, such as a missing `--history` or `--out`. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints the write outcome `{plannedPaths, writtenPaths, diagnostics, isFailing}`. There is no published schema.

## See also

- [`monitor run`](monitor-run.md)
- [`monitor daemon`](monitor-daemon.md)
- [Keep API monitor run history and write a dashboard](../guides/monitor-history-and-dashboard.md)
- [API monitoring CLI quickstart](../quickstarts/monitor.md)
