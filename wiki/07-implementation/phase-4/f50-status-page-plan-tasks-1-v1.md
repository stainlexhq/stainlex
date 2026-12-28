---
title: F50 status page plan, tasks 1 (v1) — the monitor (M22, 1700–1711)
version: 1
status: draft 2026-12-28, awaiting the user
milestone: M22
---

# F50 status page plan, tasks 1

Tasks of the [plan][pl] for the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. The plan's rules (§5), gates (§6) and rulings
X-1 to X-11 (§8) apply to every task. Paths: **`S/`** is `packages/status/src/`, **`V/`** `packages/status-server/src/`,
**`N/`** `packages/status-runners/src/`, **`M/`** `packages/monitor/src/`, **`R/`** `packages/monitor-runners/src/`,
**`C/`** `apps/cli/src/`. A bare file name is in the folder of the one before it. A spec sits beside its file.

## M22 — monitor groundwork (1700–1711)

The gaps are in [appendix 2 §G][a2]. The whole milestone ships as a monitor release and is useful with no status page.

### Task 1700: export the drawing parts and make room (S)
- **Goal.** Another package can use the monitor's HTML escaping, uptime bars and theme.
- **Files.** Create `M/page-parts.exports.ts`, `M/interfaces/i-chart-bar.ts`; change `M/index.ts` (one `export *` line,
  since it is at its 300 lines), `M/services/html-dashboard-chart.service.ts` (takes a neutral bar input).
- **Depends on.** —
- **Build.** [Appendix 2 §G][a2], last row. The dashboard maps its own locations onto the neutral input; its bytes stay
  the same.
- **Failing tests first.** `it('exports escaping, bars and theme tokens from the package root')`; `it('draws the same
  dashboard bytes as before the split')`.
- **Done when.** Both pass and no monitor file is over its size limit.
- **Risk.** Low. The dashboard goldens catch a changed byte.

### Task 1701: `--concurrency`, default 16 (S)
- **Goal.** 100 hanging checks no longer take 12 minutes.
- **Files.** Change `M/constants/monitor-defaults.constant.ts`, `M/services/monitor-run.service.ts`,
  `M/interfaces/i-monitor-run-request.ts`, `i-monitor-daemon-request.ts`, `C/services/monitor-run-command.service.ts`,
  `monitor-daemon-command.service.ts`, `monitor-serve-command.service.ts`, `C/constants/cli-command-groups.constant.ts`
  and its golden, `docs/cli/commands/monitor-run.md`, `monitor-daemon.md`, `monitor-serve.md`.
- **Depends on.** —
- **Build.** [Appendix 2 §G][a2], row 4.
- **Failing tests first.** `it('runs 100 checks that hang to 30 s in 3.5 minutes on a fake timer')`; `it('refuses a
  concurrency below 1')`.
- **Done when.** The flag is in the generated CLI reference and works on `run`, `daemon` and `serve`.
- **Risk.** More sockets at once on small runners. The docs say how to lower it.

### Task 1702: one `failed` transition (M)
- **Goal.** "This check started failing" is decided in one place.
- **Files.** Change `M/interfaces/i-check-transition.ts`, `M/services/check-transition.service.ts`,
  `webhook.alert-channel.ts`, `pagerduty.alert-channel.ts`, `slack-message.service.ts`, `email.alert-channel.ts`.
- **Depends on.** —
- **Build.** [Appendix 2 §G][a2], row 2. Channels read the transition and stop working it out.
- **Failing tests first.** `it('gives one failed transition with failingSince on the first failure')`; `it('gives none
  on the second failure')`; `it('sends what every channel sent before')`, over the M17 payload fixtures.
- **Done when.** No channel compares `consecutiveFailures` itself.
- **Risk.** PagerDuty also retries a failed trigger on the next run; its spec must stay unchanged.

### Task 1703: the outage log (M)
- **Goal.** An outage's start survives its end.
- **Files.** Create `M/interfaces/i-outage-record.ts`, `M/services/outage-log.service.ts`; change
  `M/interfaces/i-monitor-check-state.ts`, `M/services/monitor-state-text.function.ts`.
- **Depends on.** 1702.
- **Build.** `outages` of [appendix 2 §G][a2]: opened on the failed transition, closed on recovery, newest 500,
  `isSlowOnly`: true while every failed run of the outage was `slow`, which means that only response-time assertions
  failed. An old state file without the field still reads.
- **Failing tests first.** `it('keeps the start, end and failed runs of an outage after recovery')`; `it('keeps the
  newest 500 outages')`; `it('reads a state file from before M22')`; `it('calls a run slow when only response-time
  assertions failed')`; `it('is no longer slow only after one real failure')`.
- **Done when.** The log is a pure function of the old log and a run's transitions.
- **Risk.** Low. The rule for slow lives here and nowhere else (X-9).

### Task 1704: a run has a deadline (M)
- **Goal.** A run ends before its host kills it, and says which checks it did not reach.
- **Files.** Create `M/services/run-deadline.service.ts`; change `M/services/monitor-run.service.ts`,
  `M/enums/monitor-check-status.enum.ts` (`notRun`), `M/schemas/monitor-run-report.schema.ts`,
  `R/services/lambda-runner-config.function.ts`, `C/services/monitor-serve.service.ts`.
- **Depends on.** 1701.
- **Build.** [Appendix 2 §G][a2], row 3. The time comes from `IClock`; the Lambda and Cloud Run entries pass a deadline
  under their 300 s limit. A check not reached is no failure and no recovery.
- **Failing tests first.** `it('stops starting checks at the deadline and reports the rest as not run')`; `it('sends
  alerts and writes state before 300 s when 100 checks hang')`; `it('does not alert for a check that was not run')`.
- **Done when.** The report schema accepts old reports and the new status.
- **Risk.** A new status reaches every reporter; the compiler's exhaustive switches must find them all.

### Task 1705: results are written every 15 seconds (M)
- **Goal.** A run that dies has stored what it learned.
- **Files.** Create `M/services/partial-run-writer.service.ts`; change `M/services/run-persistence.service.ts`,
  `M/services/monitor-run.service.ts`.
- **Depends on.** 1704.
- **Build.** [Appendix 2 §G][a2], row 3. State and history are replaced under the same run id, so the last write wins
  and nothing is counted twice.
- **Failing tests first.** `it('has stored the finished checks when the run is killed at 40 s')`; `it('counts a check
  once after three partial writes')`; `it('keeps running when a partial write fails')`.
- **Done when.** The run-history acceptance of M17 passes unchanged.
- **Risk.** Several writes a run on stores priced per write. The docs give the new sum.

### Task 1706: the status feed, on disk (M)
- **Goal.** One small file says which checks fail and since when.
- **Files.** Create `M/interfaces/i-status-feed.ts`, `i-status-feed-check.ts`, `M/services/status-feed.service.ts`,
  `status-feed-text.function.ts`, `M/status-feed.exports.ts`; change `M/ports/run-history-store.port.ts`,
  `M/services/file.run-history-store.ts`, `run-history-key.function.ts`, `run-persistence.service.ts`.
- **Depends on.** 1700, 1703, 1705.
- **Build.** `history/feed/<location>.json` of [appendix 2 §G][a2], written with each partial write and at the end. The
  letters are `p`, `f`, `s`, `k` and `n`. Host names only, and none that came from a secret (X-5). - **Failing tests
  first.** `it('writes since and the last ten runs of each check')`; `it('says the run is not finished in a partial
  feed')`; `it('stays under 20 KB for 100 checks')`; `it('writes the letters for slow, skipped and not run')`;
  `it('holds host names and never a path, a query or a port')`; the secret sentinel scan.
- **Done when.** The feed's reader is exported and refuses a newer schema version by name.
- **Risk.** The feed is private. The docs of 1711 say it must never go to a public store.

### Task 1707: the status feed, in object stores (S)
- **Goal.** The admin can read the feed from another provider.
- **Files.** Change `R/services/object.run-history-store.ts`, `s3.run-history-store.ts`, `gcs.run-history-store.ts`,
  `r2.run-history-store.ts`, `routing.run-history-store.ts`, `d1.run-history-store.ts`.
- **Depends on.** 1706.
- **Build.** The same key in S3, Cloud Storage and the R2 store. D1 keeps none and says so once ([part 3 §20][d3], the
  Monitor row).
- **Failing tests first.** `it('writes the feed under the same key in every object store')`; `it('says once that history
  in D1 has no status feed')`.
- **Done when.** The shared store contract covers the feed.
- **Risk.** Low.

### Task 1708: daily files of their own (M)
- **Goal.** Daily figures outlive the raw records.
- **Files.** Create `M/interfaces/i-check-day.ts`, `M/services/check-day.service.ts`; change
  `M/ports/run-history-store.port.ts`, `M/services/file.run-history-store.ts`, `R/services/object.run-history-store.ts`,
  `R/services/d1.run-history-store.ts`, `R/constants/d1-statements.constant.ts`,
  `packages/monitor/templates/cloudflare-monitor-d1-schema.sql`, `R/services/run-history-prune.function.ts`.
- **Depends on.** 1700, 1706.
- **Build.** `history/days/…` of [appendix 2 §G][a2], kept 400 days whatever `keepDays` says, with the latency counts
  the dashboard draws. In D1 the table `_stainlex_monitor_day`, one row per group of checks, location and day (X-10).
- **Failing tests first.** `it('counts passed, failed, skipped and missed runs apart')`; `it('keeps 400 days when
  keepDays is 30')`; `it('loses no run when two partial writes cross midnight')`; `it('keeps a day in D1 in groups of at
  most 200 checks and 90,000 bytes')`; `it('replaces all rows of a D1 day together when a check is added')`.
- **Done when.** The store contract passes on every adapter it applies to.
- **Risk.** An existing D1 database lacks the table until its owner applies the schema file again; 1709 keeps the days
  in the summary until then.

### Task 1709: the summary loses its days (M)
- **Goal.** The object rewritten each minute is small.
- **Files.** Create `M/services/dashboard-days.service.ts`, `summary-days-conversion.service.ts`; change
  `M/services/run-history-summary.service.ts`, `run-history-text.function.ts`, `dashboard-model.service.ts` (split
  first: 285 lines), `M/interfaces/i-run-history-check-summary.ts`.
- **Depends on.** 1708.
- **Build.** The dashboard reads days from the daily files. The first run after the upgrade moves the summary's days
  into them.
- **Failing tests first.** `it('no longer grows with the days kept')`; `it('moves the old days once and loses none')`;
  `it('shows the same uptime after the upgrade')`; `it('keeps the days in the summary while the D1 table is missing and
  says so')`.
- **Done when.** The dashboard goldens are unchanged, and the new summary size for 100 checks is measured and written
  down.
- **Risk.** The one step that rewrites users' data. It writes the new files before it drops the old field, and a stopped
  conversion runs again.

### Task 1710: two fixes on the way (S)
- **Goal.** `--dashboard s3://` writes to the bucket, and excerpts can be off on Lambda and Workers.
- **Files.** Change `R/services/routing.run-report-store.ts`, `packages/core/src/monitor.wiring.ts`,
  `R/services/aws-lambda.handler-factory.ts`, `cloudflare-workers.handler-factory.ts`,
  `R/constants/runner-environment.constant.ts`, `docs/cli/guides/monitor-history-and-dashboard.md`.
- **Depends on.** —
- **Build.** [Appendix 2 §G][a2], row 6; the defects are in [the survey, §3.1 and §3.3][cs].
- **Failing tests first.** `it('writes an s3 dashboard to the bucket and nothing to disk')`; `it('leaves excerpts out on
  Lambda when switched off')`; the same for Workers.
- **Done when.** All three pass.
- **Risk.** Low.

### Task 1711: M22 docs and gate (S)
- **Goal.** A monitor release that F48 users can take.
- **Files.** Create `wiki/07-implementation/phase-4/m22-proof-v1.md`; change
  `docs/cli/guides/monitor-history-and-dashboard.md`, `docs/agents/monitor-history-alerts-conditions.md`,
  `wiki/02-spec/f48-stainlex-monitor.md` (dated note), `test/e2e/f48-acceptance-3.e2e.spec.ts`.
- **Depends on.** 1707, 1709, 1710.
- **Build.** What changed, the new files, the cost of more writes.
- **Failing tests first.** `it('has the outage in the feed after a killed run')`, end to end.
- **Done when.** `pnpm check` is green, the image smoke test passes, and the proof page names each test.
- **Risk.** Low.

[f50]: ../../02-spec/f50-status-page.md [d3]: f50-status-page-design-3-v1.md [a1]: f50-status-page-design-appendix-v1.md
[a2]: f50-status-page-design-appendix-2-v1.md [cs]: status-page-code-survey-v1.md [pl]: f50-status-page-plan-v1.md
