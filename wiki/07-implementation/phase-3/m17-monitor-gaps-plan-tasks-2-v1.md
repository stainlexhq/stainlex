---
title: M17 monitor gaps plan, tasks 2 (v1) — history, dashboard, alert channels, heartbeat
version: 1
status: draft 2026-12-15, awaiting the maintainer's decisions G-1 to G-26 (design §0)
milestone: M17
---

# M17 monitor gaps plan, tasks 2

The history lane (1210–1216), the alerts lane (1220–1224) and the heartbeat (1230) of the
[M17 plan](m17-monitor-gaps-plan-v1.md), whose global constraints and review focus apply. Shapes:
[design appendix](m17-monitor-gaps-design-appendix-v1.md). Context: [design](m17-monitor-gaps-design-v1.md) §4–§5 and
[part 2](m17-monitor-gaps-design-2-v1.md) §6. Each brief is written for the recommended option of the G-rows it waits on.

---

## History lane (1210–1216)

### Task 1210: the history port and the file store (M)
- **Files.** `ports/run-history-store.port.ts` (appendix §A.1); `interfaces/i-run-history-record.ts`,
  `i-run-history-check.ts`, `i-run-failure-detail.ts`, `i-run-history-summary.ts`, `i-run-history-check-summary.ts`
  (§A.3, §A.4); `constants/run-history.constant.ts` (`historyLatencyBucketBoundsMs`, `historyRecentKept` 50, the
  `keepDays` and `failureDetailKept` defaults); `services/run-history.service.ts` (builds the record and failure
  details from the report; folds a record into the summary); `services/file.run-history-store.ts` (keys of §C.1,
  tmp-and-rename for the summary); `run-persistence.service.ts` (after the state write, before the HTML report;
  `HistoryUnwritable` and `HistoryConflict` as Warnings); module parts; placement row `.run-history-store.ts`.
- **Behaviour.** No history path: nothing written, nothing read. A record is never rewritten.
- **Tests.** `it('folds 1,440 runs into a summary of the newest 50 results and one day')`; `it('reads p95 from the
  latency buckets')`; `it('keeps no response excerpt in a record')`; `it('warns and keeps the run when the record
  cannot be written')`; the sentinel scan over a record, a detail and a summary.
- **Commit:** `feat(monitor): run history, its port and the file store (F48)`. **Depends on:** 1204.
  **Waits on:** G-3, G-4.

### Task 1211: S3 and R2 history stores (M)
- **Files.** `runners/services/s3.run-history-store.ts` (summary replace with `If-Match` per S3-COND; list and
  delete for prune); `runners/services/r2.run-history-store.ts` (`onlyIf` per R2-PUT); the in-memory S3 and R2 fakes
  gain ETag preconditions and create-only writes.
- **Tests.** `it('refuses a summary write over a changed ETag and raises HistoryConflict')`; `it('reads a missing
  summary as empty with no problem')`; `it('writes records under the location and day prefix')`.
- **Commit:** `feat(monitor-runners): S3 and R2 run history stores (F48)`. **Depends on:** 1210, 1200 (G3).

### Task 1212: Cloud Storage and D1 history stores (M)
- **Files.** `runners/services/gcs.run-history-store.ts` (generation preconditions, as `GcsMonitorStateStore`);
  `runners/services/d1.run-history-store.ts` and `constants/d1-statements.constant.ts` (§C.2 tables, a `version`
  column for the summary; per-check summary rows when the row limit of 1200's G4 requires); `monitor-d1-schema.sql`
  template.
- **Tests.** `it('writes 3 rows a run at most when no check failed')`; `it('refuses a stale summary version')`;
  the fake GCS server's precondition spec.
- **Commit:** `feat(monitor-runners): Cloud Storage and D1 run history stores (F48)`. **Depends on:** 1210, 1200 (G4).

### Task 1213: history wiring (M)
- **Files.** `apps/cli` `--history <dir|s3://…|gs://…>` on `run`, `daemon`, `serve`; `RoutingRunHistoryStore`
  (`runners/services/routing.run-history-store.ts`); the Lambda, Workers and Cloud Run entries
  (`STAINLEX_MONITOR_HISTORY`, the R2 binding `STAINLEX_MONITOR_HISTORY_BUCKET`); `monitor init --target` templates
  (bucket permissions for the history prefix, the D1 tables, the variables); the command docs' flag lists.
- **Tests.** `m17-history-acceptance-1` (appendix §E) per store; `m17-history-acceptance-2` (two locations, one store,
  no colliding key); `it('writes no history when --history is not given')`; the init template specs.
- **Commit:** `feat(monitor): --history on every runner (F48)`. **Depends on:** 1211, 1212.

### Task 1214: retention (S)
- **Files.** `run-history.service.ts` (the first run of a UTC day calls `prune`); each store's `prune` (day prefixes
  older than `keepDays`; failure details beyond `failureDetailKept`; D1 `DELETE … WHERE startedAt < ?`).
- **Tests.** `it('deletes the day prefixes older than keepDays once a day')`; `it('keeps the newest 100 failure
  details per check')`; `it('prunes nothing on the second run of a day')`.
- **Commit:** `feat(monitor): run history retention (F48)`. **Depends on:** 1213. **Waits on:** G-5.

### Task 1217: dashboard and run report mockups, for approval (M)
- **Files.** `wiki/07-implementation/phase-3/m17-monitor-ui-mockups-v1.md` and static HTML mockups beside it (dashboard
  index, check page, run report; light and dark; desktop and narrow), built from the design tokens G-27 names and
  the layouts in design §4.11, with screenshots of each.
- **Behaviour.** Design §4.11. Realistic data from the hands-on guide's checks (passes, a failing assertion, a
  retried step, two locations). Status uses colour and a word; contrast WCAG AA in both modes.
- **Tests.** An accessibility scan of each mockup (contrast, landmarks); the static scan for external requests.
- **Commit:** `docs(m17): dashboard and run report mockups`. **Depends on:** 1203. **Waits on:** G-27 and the
  maintainer's approval of the mockups (1215 and 1218 start only after it).

### Task 1215: `monitor dashboard` (L)
- **Files.** `apps/cli/src/services/monitor-dashboard-command.service.ts` (`--history`, repeatable; `--out`;
  `--no-excerpts`); `services/dashboard-model.service.ts` (merges summaries per check and location; uptime
  24 h, 7 d, 30 d; p95; the last 50 results; the newest 5 failure details per check); `services/html-dashboard.service.ts`
  (self-contained pages, data inline, no script fetch, no external asset; the HTML report's styles reused);
  `templates/` none; writes through `IRunReportStore` (so every store can hold the site);
  `docs/cli/commands/monitor-dashboard.md`.
- **Behaviour.** Design §4.7. Empty history: an index saying no runs are recorded, never an error. A summary that
  cannot be read: the location is shown as unavailable with `HistoryUnreadable`.
- **Tests.** `m17-dashboard-acceptance-1`; `it('renders the same bytes twice from the same history')`; `it('shows a
  column per location')`; `it('leaves excerpts out with --no-excerpts')`; `it('requests nothing when
  opened')` (a static scan for `fetch`, `http`, `src=` to another origin); the sentinel scan over every page.
- **Commit:** `feat(monitor): a static dashboard from run history (F48)`. **Depends on:** 1214, 1217 (approved
  mockups).
  **Waits on:** G-6, G-7.

### Task 1216: `--dashboard` on every run, and CI (M)
- **Files.** `run`, `daemon`, `serve` and the runner entries take `--dashboard <prefix>` / `STAINLEX_MONITOR_DASHBOARD`
  and rebuild after the history write (failing open, `DashboardUnwritable`); the GitHub template: commented
  `--history s3://…` and OIDC credentials lines; the GitLab template likewise.
- **Tests.** `it('rebuilds the dashboard after the run and keeps the run when it cannot')`; the workflow template
  spec; `it('writes no dashboard without the flag')`.
- **Commit:** `feat(monitor): rebuild the dashboard after each run (F48)`. **Depends on:** 1215.
  **Waits on:** G-6, G-8.

## Alerts lane (1220–1224)

### Task 1218: the run report in the stainlex theme (M)
- **Files.** `packages/monitor/src/constants/html-run-report.constant.ts` and `services/html-run-report.service.ts`
  (the approved run-report mockup: step list with request, status, timing, extracted variables and each assertion's
  expected and actual values; location and run id; light and dark), sharing the theme module 1215 uses; the
  `docs/cli` report page.
- **Behaviour.** Design §4.11. Still one self-contained file, no script fetch, no external asset; the content and
  the redaction are unchanged, only the presentation.
- **Tests.** The existing `html-run-report.service.spec.ts` cases; `it('renders the same content in the new
  layout')`; `it('requests nothing when opened')`; the sentinel scan.
- **Commit:** `feat(monitor): the HTML run report in the stainlex theme (F48)`. **Depends on:** 1217 (approved
  mockups), 1203.

### Task 1220: the email channel (M)
- **Do first.** Check `nodemailer`'s licence and newest release against `minimumReleaseAge` and `trustPolicy`; record
  the result in the task report (appendix §G G10). Stop and report if either fails.
- **Files.** `ports/mail-transport.port.ts`, `interfaces/i-mail-message.ts`, `i-mail-send-outcome.ts`;
  `services/email.alert-channel.ts` (appendix §D.2, plain text from the report); `services/refusing.mail-transport.ts`;
  `packages/core/src/services/nodemailer.mail-transport.ts` (`requireTLS`, 30 s timeouts, the SMTP URL from the
  environment); core's wiring and the Lambda entry bind it.
- **Tests.** `it('sends the failure text as plain text')`; `it('records a 5xx SMTP reply as failed with the reply
  code')`; `it('never prints the SMTP URL')`; one spec against a loopback SMTP fake.
- **Commit:** `feat(monitor): an email alert channel over SMTP (F48)`. **Depends on:** 1204. **Waits on:** G-10.

### Task 1221: the PagerDuty channel (M)
- **Files.** `services/pagerduty.alert-channel.ts` (appendix §D.1); `interfaces/i-monitor-check-state.ts`
  (`openIncidents`, appendix §A.6) and the state schema; `check-transition.service.ts` (trigger on the change to failing
  or when failing with no open alert; resolve when passing with one); `constants/pagerduty.constant.ts` (the endpoint,
  limits from PD-SEND).
- **Tests.** `it('sends one trigger on the first failure and none on the second')`; `it('retries a trigger that was
  not delivered on the next failing run')`; `it('resolves once on recovery')`; `it('cuts the dedup key to 255 and
  the summary to 1,024 characters')`; `it('does not retry a 400')`; `it('reads a state without openIncidents')`.
- **Commit:** `feat(monitor): a PagerDuty Events v2 alert channel (F48)`. **Depends on:** 1204, 1200 (G1, G6).
  **Waits on:** G-11, G-12, G-25.

### Task 1222: the signed webhook channel (M)
- **Files.** `services/webhook.alert-channel.ts` (appendix §D.3; Web Crypto HMAC); `services/standard-webhook-signature.function.ts`.
- **Tests.** `it('signs id.timestamp.body so a reference verifier accepts it')` (the Standard Webhooks test vector);
  `it('keeps webhook-id across retries')`; `it('sends one event per check change and run.completed under every-run')`;
  `it('runs in the Workers bundle')`.
- **Commit:** `feat(monitor): a signed webhook alert channel (F48)`. **Depends on:** 1204. **Waits on:** G-13, G-14.

### Task 1223: delivery failures everywhere (M)
- **Files.** `html-run-report.service.ts` (a "Deliveries" section); `apps/cli` reporters for `run`, `daemon` and
  `serve` (one stderr line per failed delivery: channel, kind, status, redacted reason); `monitor-serve` body
  `deliveriesFailed`; `run-once-summary.function.ts`; `monitor explain` (names failed deliveries);
  `docs/cli/commands/monitor-run.md`, `monitor-serve.md`, `monitor-daemon.md` (exit codes and body, design §5.8).
- **Tests.** `m17-alerts-acceptance-1`, `m17-alerts-acceptance-2`; `it('writes one stderr line per failed delivery')`;
  `it('exits 1 when an email was not delivered')`; `it('answers 200 with deliveriesFailed from serve')`.
- **Commit:** `feat(monitor): record and surface every failed delivery (F48)`. **Depends on:** 1220, 1221, 1222.
  **Waits on:** G-15.

### Task 1224: bundle and init for channels (S)
- **Files.** `monitor-bundle-refusal.service.ts` (`BundleChannelUnsupported` for email on Workers);
  `monitor-deploy-template.service.ts` (secret slots from `config.yml`'s `{{env.NAME}}` references, as from checks);
  `monitor-bundle.service.ts` (copies `config.yml`).
- **Tests.** `it('refuses an email channel for cloudflare-workers and writes nothing')`; `it('lists the routing key as
  a secret slot in template.yaml')`; `it('writes no secret value into any deploy file')`.
- **Commit:** `feat(monitor): alert channels in bundles and deploy files (F48)`. **Depends on:** 1223.

## Heartbeat (1230)

### Task 1230: the heartbeat (M)
- **Files.** `services/heartbeat.service.ts` (design 2 §6.3: `url` or `failUrl`, `GET`, 10 s timeout, one retry);
  `run-persistence.service.ts` or `run-monitor-once.function.ts` (after the writes); `monitor-daemon.service.ts`
  (every pass, also with nothing due); `serve` and the runner entries; the report's `heartbeat`; `HeartbeatFailed`
  and its stderr line; the `init` templates (heartbeat variables as secret slots).
- **Tests.** `m17-heartbeat-acceptance-1`; `it('pings url when a check failed but the monitor is healthy')`;
  `it('pings failUrl when the state was unwritable')`; `it('pings nothing and warns nothing when no heartbeat is
  set')`; `it('keeps the exit code when the ping fails')`; `it('pings on a daemon pass with nothing due')`;
  `it('ships no default heartbeat URL')`.
- **Commit:** `feat(monitor): a heartbeat to a URL the user configures (F48)`. **Depends on:** 1223, 1200 (G5).
  **Waits on:** G-16, G-17.
