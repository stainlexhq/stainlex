---
title: M17 monitor gaps plan (v1) — tasks 1200–1262, history, alerts, heartbeat, locations, conditions (F48)
version: 1
status: approved 2026-12-15; decisions G-1 to G-27 ruled (design §0); tasks 1215 and 1218 also wait on the approved mockups (1217)
milestone: M17
---

# M17 monitor gaps plan

> **For agentic workers:** use superpowers:subagent-driven-development. Each task's brief is its section below or on
> [tasks 2](m17-monitor-gaps-plan-tasks-2-v1.md) (history, dashboard, alerts, heartbeat) and
> [tasks 3](m17-monitor-gaps-plan-tasks-3-v1.md) (conditions, importer, locations, docs, close, self-review). Read the
> [M17 design](m17-monitor-gaps-design-v1.md) and [part 2](m17-monitor-gaps-design-2-v1.md) once for context. Every
> shape a brief names has its single canonical copy on the [design appendix](m17-monitor-gaps-design-appendix-v1.md);
> a brief cites the section, never restates it.

**Goal.** Close the five gaps between `stainlex monitor` and hosted API monitors named by the maintainer on
2026-12-15: run history and a self-hosted dashboard; email, PagerDuty and signed-webhook alerts with every delivery
recorded; a heartbeat to a URL the user configures; several locations sharing history without double alerts; and
condition steps, with importer markers instead of silent drops. Stainlex is the open-source SDK generator with the
full functionality of Stainless and native `stainless.yml` migration.

**Spec.** [F48](../../02-spec/f48-stainlex-monitor.md); P8, D135–D141 and the proposed D142–D146 in the
[phase 3 decision log](../../06-decisions/decision-log-phase-3.md); the M13 and M16 pages, whose behaviour M17 keeps.
**Every task is written for the recommended option of each G-decision.** A ruling against a recommendation changes
the briefs that list it under "Waits on" before dispatch. The branch is a monitor integration branch from `develop`,
named by the controller; lanes stack on it in `C:/AtoaWorkspace/stainlex/worktrees/monitor-lane-*` (check a lane is
free first).

## Global constraints

- **Every M13 and M16 global constraint holds** ([M13 plan](m13-monitor-plan-v1.md), [M16 plan](m16-serverless-runners-plan-v1.md)):
  code limits, ports not globals, diagnostics, secrets, determinism, the runtime-neutral run path, no cloud, never
  inventing a provider fact. This list adds to them.
- **P8.** Every request M17 adds goes to a URL, store, SMTP server or routing key the user configured. No stainlex
  endpoint, coordinator, heartbeat or default URL appears in source, templates, docs or tests. A spec asserts that no
  default heartbeat or channel URL exists.
- **No network in any spec:** channels, PagerDuty and heartbeats hit `NodeScriptedServer` through
  `LoopbackOnlyHttpRequester`; SMTP is an in-memory `IMailTransport` or a loopback fake; stores are the M16
  in-memory fakes extended with create-only writes.
- **Opt-in.** Without `config.yml`, `--history`, `--location`, `if` or markers, every M13 and M16 spec passes with
  unchanged assertions; the determinism compare runs in the seams (1202–1204).
- **History, dashboard, quorum and heartbeat fail open:** never fail a check, never delay or suppress an alert.
- **New dependency:** `nodemailer` only (task 1220), after its licence and release age pass the supply-chain rules.
- **Secrets.** The sentinel scanner runs over every record, summary, claim, dashboard page and payload a spec writes.

## Review focus

Each failure mode is pinned by a named test; a reviewer checks the test exists and fails without the fix.
1. **An alert is suppressed by coordination.** `m17-locations-acceptance-2` (1252); `it('alerts alone when the
   claim write fails')` (1251).
2. **One location's blip pages twice, or a recovery closes an incident the quorum still sees.**
   `m17-locations-acceptance-1` (1252).
3. **A failed delivery leaves no trace.** `m17-alerts-acceptance-2` (1223); `it('writes one stderr line per failed
   delivery')` (1223).
4. **The heartbeat lies.** `m17-heartbeat-acceptance-1` (1230): `url` on an API failure, `failUrl` on a failed delivery.
5. **A secret reaches history, a dashboard or a payload.** The sentinel scan in 1210, 1215, 1220–1222.
6. **An importer drop is silent.** `m17-import-acceptance-1` (1243): every `manual` item has one marker.
7. **A condition and an assertion disagree on an operator.** `it('evaluates each operator as the assertion does')`
   (1241).
8. **Two writers collide in history.** `m17-history-acceptance-2` (1213).
9. **Today's users see a change.** The full M13 and M16 suites after 1202–1204; the determinism compare.

---

## Task index

| Task | Lane | Size | What | Waits on |
|---|---|---|---|---|
| 1200 | spike | S | Provider facts: raw 14 (appendix §G G1–G6) | G-26 |
| 1201 | seams | S | The thirteen new `Monitor/*` rows | — |
| 1202 | seams | M | `config.yml`: schema, loader, `monitor schema --settings`, `alerts:` | G-2, G-9 |
| 1203 | seams | M | `runId`, `--location`, report additions | G-18, G-24 |
| 1204 | seams | M | `IAlertChannel`, the fan-out, the Slack channel, `deliveries` | G-9, G-24 |
| 1210–1216 | history | — | Store port and adapters, wiring, retention, `monitor dashboard`, `--dashboard` ([tasks 2](m17-monitor-gaps-plan-tasks-2-v1.md)) | G-3–G-8 |
| 1220–1224 | alerts | — | Email, PagerDuty, webhook, delivery failures, bundle and init ([tasks 2](m17-monitor-gaps-plan-tasks-2-v1.md)) | G-10–G-15, G-25 |
| 1230 | alerts | M | The heartbeat ([tasks 2](m17-monitor-gaps-plan-tasks-2-v1.md)) | G-16, G-17 |
| 1240–1244 | conditions | — | Spike, condition step, importer conversion, markers, channel import ([tasks 3](m17-monitor-gaps-plan-tasks-3-v1.md)) | G-22, G-23 |
| 1250–1252 | locations | — | Shared store, quorum and claims, acceptance ([tasks 3](m17-monitor-gaps-plan-tasks-3-v1.md)) | G-19–G-21 |
| 1260–1262 | close | — | Docs, names and proof, the gate ([tasks 3](m17-monitor-gaps-plan-tasks-3-v1.md)) | — |

**Order (G-1, recommended, pending the maintainer's decision).**
- **Seams, one lane:** 1200 and 1201 at once (1200 waits on G-26); 1202 → 1203 → 1204, in sequence, because each
  changes the loader, `MonitorRunService` or the report.
- **Three lanes** from the seams tip, one worktree each:
  - **History:** 1210 → (1211 ∥ 1212) → 1213 → 1214 → 1215 → 1216.
  - **Alerts:** 1220 ∥ 1221 ∥ 1222 (one worktree, in that order if slots are short) → 1223 → 1224 → 1230.
  - **Conditions:** 1240 (needs a real export from the maintainer; the lane proceeds on RS-API without it) →
    1241 → 1242 → 1243; 1244 after 1243 and the alerts lane's 1222.
- **Locations, last:** 1250 after 1213; 1251 after 1250, 1215 and 1223; 1252 after 1251.
- **Close:** 1260 after every lane; 1261 after 1260; 1262 last.
- **Merging:** the lanes touch `packages/monitor/src/index.ts`, core's wiring and the CLI's monitor command service;
  the controller merges history, then alerts, then conditions, and the next lane rebases.
- **Why this order.** Multi-location needs the history store (quorum reads summaries) and the channels (claims gate
  them). The heartbeat's fail ping reports failed deliveries, so it follows them. Conditions touch the step schema
  and the importer, nothing else, so they run beside the rest. History is the maintainer's biggest gap, so its lane
  starts first and is the critical path.

**Estimate** (the estimating-build-progress skill: S about 30 min, M about 1 h, L about 1.75 h, the gate about 1.75 h,
each with review and a fix round). 29 tasks: 6 S, 19 M, 3 L and the gate, about 29 agent hours of task work.
Longest chain: seams (3.5 h) → history with 1211 ∥ 1212 (6.25 h) → locations (3.75 h) → close (3.25 h) ≈ 16.75 h,
plus the 25% blocker buffer: **about 19–25 agent hours wall clock** with three lanes in parallel, dominated by the
history lane and `monitor dashboard` (1215). Human steps, separate: ruling on G-1 to G-26 (about 1 h), a real Runscope
export with condition steps for 1240 (about 15 min), approving the `nodemailer` pin (1220).

---

## M17 — seams

### Task 1200: spike, provider facts from documentation (S)
- **Question.** What do the providers' own pages say for appendix §G items G1–G6 (PagerDuty `event_action` and
  `severity`, Slack error codes, R2's create-only `onlyIf`, D1 row and statement size, Better Stack's methods)?
- **Do.** Only if G-26 is approved: read-only fetches of documentation pages, each URL with its retrieval date,
  paraphrased. No console, API or CLI call. Without approval: record "not run" and stop.
- **Pass.** Each item cited or kept UNCONFIRMED with the reason. **Fallback.** Briefs keep the UNCONFIRMED marks; R2
  quorum refuses with `QuorumUnavailable` (fail open).
- **Files.** `wiki/99-method/raw/14-monitor-gap-facts.md` (create; immutable once committed); its `99-method/index.md`
  row. **Commit:** `docs(wiki): raw 14, monitor gap provider facts (F48)`.
- **Depends on:** G-26. **Produces:** the sources 1211, 1212, 1221, 1230 and 1251 cite.

### Task 1201: the new `Monitor/*` rows (S)
- **Files.** `wiki/02-spec/f04-diagnostics.md`: appendix §E's thirteen rows, "Specified on" F48, as a dated addition;
  `packages/diagnostics/src/constants/stainlex-diagnostics.constant.ts` regenerated by
  `node tools/generate-diagnostic-catalogue.mjs`.
- **Tests.** `node tools/generate-diagnostic-catalogue.mjs --check`; `it('catalogues Monitor/QuorumUnavailable at
  Warning, owner F48')`; `python tools/verify-wiki.py`.
- **Commit:** `feat(diagnostics): the monitor gap diagnostics (F48)`. **Depends on:** —. **Produces:** the codes every
  later task raises. **Waits on:** the names page for the codes.

### Task 1202: `config.yml` (M)
- **Files.** `schemas/monitor-settings.schema.ts` (appendix §B rules); `interfaces/i-monitor-settings-file.ts`,
  `i-monitor-channel-config.ts`, `i-monitor-heartbeat-config.ts`, `i-monitor-history-config.ts`,
  `i-monitor-quorum-config.ts`; `check-file-loader.service.ts` (reads `config.yml` when present, through
  `IMonitorFileSource`; `ICheckFileLoad.settings`); `check-file-semantic.service.ts` (`alerts:` names exist,
  `Monitor/AlertChannelUnknown`; every secret-bearing value is exactly `{{env.NAME}}`); `schemas/monitor-check-file.schema.ts`
  (`alerts`); `apps/cli` `monitor schema --settings`; `docs/cli/commands/monitor-schema.md`.
- **Behaviour.** No file: `settings` is the empty default and nothing changes. A `slack:` route and `alerts:` combine.
- **Tests.** `it('loads no settings and changes nothing when config.yml is absent')`; `it('refuses a literal routing
  key with LiteralSecret')`; `it('raises AlertChannelUnknown for an unknown alerts name')`; `it('prints the settings
  schema')`; the loader specs unchanged; the determinism compare.
- **Commit:** `feat(monitor): the config.yml settings file (F48)`. **Depends on:** 1201. **Waits on:** G-2, G-9.

### Task 1203: run identity (M)
- **Files.** `interfaces/i-monitor-run-report.ts` (appendix §A.2: `runId`, `location`, `heartbeat`);
  `schemas/monitor-run-report.schema.ts` (optional fields); `interfaces/i-monitor-run-request.ts`,
  `i-monitor-daemon-request.ts`, `i-monitor-run-once-request.ts` (`location`); `services/run-id.function.ts`
  (`IClock` + `IRandom`); `apps/cli` `--location` on `run`, `daemon`, `serve`; `runners/`
  `STAINLEX_MONITOR_LOCATION` through `IRunnerEnvironment`; `html-run-report.service.ts` and `slack-run-context.service.ts`
  (show a location other than `default`).
- **Tests.** `it('gives two runs sortable distinct ids under a fake clock')`; `it('refuses a location outside the
  pattern')`; `it('keeps the Slack card unchanged for location default')`; the report schema validates old reports.
- **Commit:** `feat(monitor): run id and location in the run report (F48)`. **Depends on:** 1202.
  **Waits on:** G-18, G-24.

### Task 1204: the alert-channel port (M)
- **Files.** `ports/alert-channel.port.ts`, `interfaces/i-alert-event.ts`, `i-delivery-outcome.ts`,
  `i-delivery-result.ts`; `enums/alert-channel-kind.enum.ts`, `delivery-status.enum.ts` (appendix §A.1, §A.2);
  `services/slack.alert-channel.ts` (today's render and post, unchanged); `notification.service.ts` (fan-out per
  channel, the existing retry policy, one delivery result each); `monitor-run.service.ts` (`deliveries`;
  `notifications` filled from the Slack deliveries exactly as today; `isFailing` on any failed delivery);
  `interfaces/i-monitor-module-parts.ts` (`alertChannels` factory); core's wiring; placement rows for
  `.alert-channel.ts`.
- **Tests.** `it('fills notifications exactly as before for a Slack-only run')`; `it('records one delivery per
  channel')`; `it('fails the run when any channel fails')`; the M13 Slack specs unchanged.
- **Commit:** `feat(monitor): an alert-channel port with Slack as its first channel (F48)`. **Depends on:** 1203.
  **Waits on:** G-9, G-24.
