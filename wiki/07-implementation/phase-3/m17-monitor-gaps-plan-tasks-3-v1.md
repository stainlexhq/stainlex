---
title: M17 monitor gaps plan, tasks 3 (v1) — conditions, importer markers, locations, docs, close
version: 1
status: draft 2026-12-15, awaiting the maintainer's decisions G-1 to G-26 (design §0)
milestone: M17
---

# M17 monitor gaps plan, tasks 3

The conditions lane (1240–1244), the locations lane (1250–1252), the docs and the close (1260–1262), and the
self-review of the [M17 plan](m17-monitor-gaps-plan-v1.md), whose global constraints and review focus apply. Shapes:
[design appendix](m17-monitor-gaps-design-appendix-v1.md). Context: [design part 2](m17-monitor-gaps-design-2-v1.md)
§7–§8. Each brief is written for the recommended option of the G-rows it waits on.

---

## Conditions lane (1240–1244)

### Task 1240: spike, a real Runscope condition export (S)
- **Question.** In a real test export from the maintainer's account: which keys does a `condition` step carry
  (`left_value`, `comparison`, `right_value`, `steps` per RS-API), which `comparison` strings appear, and how do
  email, webhook and PagerDuty settings look (appendix §G G7, G8)?
- **Do.** Read the export the maintainer supplies; never commit it. Without one: record "not run"; 1242 proceeds on
  RS-API and marks the names UNCONFIRMED.
- **Files.** A dated note on F48 with the key list (no values). **Commit:** `docs(wiki): Runscope condition export,
  observed (F48)`. **Depends on:** the maintainer's export (on the maintainer).

### Task 1241: the condition block step (L)
- **Files.** `interfaces/i-monitor-condition-config.ts`, `i-condition-evidence.ts`; `i-monitor-step-config.ts` (`if`,
  `steps`, appendix §A.5); `schemas/monitor-step.schema.ts` (a sixth kind: `if` with `steps`, no `if` inside);
  `interfaces/i-loaded-step.ts` (`guard`); `loaded-check-builder.service.ts` (flattens blocks as it expands `use`;
  the 100-step limit counts inner steps); `step-executor.service.ts` and `check-run.service.ts` (evaluate the guard
  once per attempt with `ComparisonService`; `skipped` with the reason; `ConditionUnresolved`); the step result's
  `condition`; `slack-failure-detail.service.ts`, `html-run-report.service.ts`, `monitor-explain.service.ts`
  ("condition false: steps 4–6 skipped"); the report schema.
- **Tests.** `m17-condition-acceptance-1`; `it('evaluates each operator as the assertion does')` (a table over every
  `ComparisonOperator`); `it('re-evaluates the condition on a retry')`; `it('refuses an if inside an if')`;
  `it('fails the check at the block when a template has no value')`; `it('reports skipped inner steps as not
  failed')`; `it('runs a block in the Workers bundle')`; the existing step specs unchanged.
- **Commit:** `feat(monitor): condition steps (F48)`. **Depends on:** 1204. **Waits on:** G-22.

### Task 1242: the importer converts conditions (M)
- **Files.** `runscope-step-mapper.service.ts` (`condition` → block, design 2 §8.4; embedded steps through `mapStep`
  with `/steps/<i>/steps/<j>`); `interfaces/i-runscope-step.ts` (`left_value`, `comparison`, `right_value`, `steps`);
  `enums/runscope-step-type.enum.ts` and `constants/runscope-assertion-names.constant.ts` (`ghost-inspector` beside
  `ghost`); `runscope-check-assembler.service.ts`; the coverage fixture gains a condition with fields, and its
  `expected/` report is regenerated; the fidelity page gets a dated note.
- **Tests.** `it('converts a condition with a confirmed comparison as exact')`; `it('marks the comparison name
  UNCONFIRMED when it is not confirmed')`; `it('maps ghost-inspector as a Ghost Inspector step')`; the import
  expected-report specs.
- **Commit:** `feat(monitor): import Runscope condition steps (F48)`. **Depends on:** 1241, 1240.

### Task 1243: importer markers (M)
- **Files.** `interfaces/i-unconverted-step.ts`, `i-unconverted-setting.ts`; the step and check-file schemas
  (`unconverted`); `check-run.service.ts` (an `unconverted` step never runs: `skipped`, `StepUnconverted` once per
  check per run); the loader (`CheckUnconverted`); `runscope-check-assembler.service.ts` (every `manual` item becomes
  one marker where its source was, appendix §F; `skipped: true` adds a check marker);
  `runscope-import-report.service.ts` ("Markers written" with file and line); `check-file-writer.service.ts`.
- **Tests.** `m17-import-acceptance-1`; `it('writes a step marker where a Ghost Inspector step was')`; `it('never
  runs an unconverted step')`; `it('keeps the check passing when only a marker is skipped')`; `it('copies no source
  JSON into a marker')`; the four fixtures' expected reports and files regenerated and reviewed.
- **Commit:** `feat(monitor): mark every unconverted Runscope item in the check file (F48)`. **Depends on:** 1242.
  **Waits on:** G-23.

### Task 1244: the importer writes alert channels (M)
- **Files.** `runscope-notification-mapper.service.ts` (emails → email channel, webhooks → webhook channel, a
  PagerDuty integration → PagerDuty channel, appendix §F; secrets moved to `{{env.NAME}}` by `ImportSecretService`);
  `runscope-import-planner.service.ts` (writes `config.yml` only when absent, else prints "Add to config.yml");
  the report sections.
- **Tests.** `it('writes an email channel with the recipients and no secret')`; `it('moves a PagerDuty routing key to
  an environment reference')`; `it('prints the channel block when config.yml exists')`; the expected reports.
- **Commit:** `feat(monitor): import Runscope notifications as alert channels (F48)`. **Depends on:** 1243, 1222,
  1202. **Waits on:** G-9.

## Locations lane (1250–1252)

### Task 1250: one store across providers (M)
- **Files.** `runners/services/aws-sdk.s3-object-client.ts` (an optional endpoint); `STAINLEX_MONITOR_S3_ENDPOINT`;
  the CLI's store URLs for an S3-compatible endpoint (name per the names page); the Lambda and Cloud Run templates
  (commented endpoint and credential slots); the dashboard's per-location columns from several locations.
- **Tests.** `it('sends S3 requests to the configured endpoint')`; `it('merges three locations in one store into one
  dashboard row per check')`; `it('keeps the default AWS endpoint when none is set')`.
- **Commit:** `feat(monitor-runners): an S3-compatible endpoint for a shared history store (F48)`.
  **Depends on:** 1213. **Waits on:** G-21.

### Task 1251: quorum and claims (L)
- **Files.** `ports/alert-claim-store.port.ts`, `interfaces/i-alert-claim.ts` (appendix §A.1, §C.3); each history
  adapter's claim methods (create-only per design 2 §7.5: S3 `If-None-Match`, GCS `ifGenerationMatch=0`, D1 primary
  key, R2 `onlyIf`, file `wx`); `services/quorum.service.ts` (freshness, failing, passing, unknown); the fan-out
  (send on a created claim; `deduplicated` on `exists`; alone on `unavailable`, `QuorumUnavailable`); the summary's
  `openClaim`; the state's last seen `seq`.
- **Tests.** `it('decides unknown when fewer fresh locations than minFailingLocations reported')`; `it('lets one of two
  racing locations create the claim')`; `it('alerts alone when the claim write fails')`; `it('resolves only through a
  resolve claim')`; `it('behaves as today with minFailingLocations 1')`.
- **Commit:** `feat(monitor): alert quorum across locations without a coordinator (F48)`.
  **Depends on:** 1250, 1215, 1223, 1200 (G3). **Waits on:** G-19, G-20.

### Task 1252: locations acceptance (M)
- **Files.** `test/` acceptance specs over three in-process locations sharing one fake store, a fake clock and
  `NodeScriptedServer` for Slack and PagerDuty.
- **Tests.** `m17-locations-acceptance-1`, `m17-locations-acceptance-2` (appendix §E); `it('sends one dedup key from
  every location')`.
- **Commit:** `test(monitor): several locations, one alert (F48)`. **Depends on:** 1251.

## Docs and close (1260–1262)

### Task 1260: the guides (M)
- **Files.** `docs/cli/commands/monitor-dashboard.md` (from 1215) reviewed; `monitor-run.md`, `monitor-daemon.md`,
  `monitor-serve.md`, `monitor-schema.md`, `monitor-import-runscope.md` (flags, exit codes, markers); the monitor
  guides: history and dashboard, alert channels, the heartbeat (pairing with a service the user picks; period and
  grace), several locations (state per location, one store, quorum, fail open), conditions; `docs/agents/monitor.md`;
  the "watch the watcher" section of the M16 guide points at the heartbeat.
- **Tests.** `python tools/verify-wiki.py`; the CLI reference generator check; `it('names no heartbeat provider as a
  default')` (a docs spec).
- **Commit:** `docs(monitor): history, alerts, heartbeat, locations and conditions (F48)`. **Depends on:** 1216, 1224,
  1230, 1244, 1252.

### Task 1261: names and proof (S)
- **Files.** [Names to confirm](m17-monitor-gaps-names-to-confirm-v1.md) updated with the names as built (a new
  version if any changed); `wiki/07-implementation/phase-3/m17-monitor-gaps-proof-v1.md` (create): each appendix §E
  test with its run, commit and date; the open G-decisions and UNCONFIRMED items. **Commit:** `docs(wiki): M17 names
  and proof (F48)`. **Depends on:** 1260.

### Task 1262: the M17 gate (S)
- **Do.** The full gate (`pnpm check`, the unit and process projects at `--maxWorkers=2`, `pnpm typecheck`, lint),
  the determinism compare, `python tools/verify-wiki.py`, `python tools/generate-exports.py`; a dated note on F48.
- **Commit:** `chore(monitor): the M17 gate (F48)`. **Depends on:** every task.

---

## Self-review

| Requirement or design section | Tasks |
|---|---|
| Gap 1: append-only run history, per-store adapters | 1210–1213 |
| Gap 1: retention | 1214 |
| Gap 1: concurrency with the existing state lease and no-overlap rules | 1210 (`HistoryConflict`), 1213 (`-2`) |
| Gap 1: a self-hosted dashboard from the user's store | 1215, 1216 |
| Gap 2: a channel abstraction, Slack as one channel | 1204 |
| Gap 2: email over the user's SMTP | 1220 |
| Gap 2: PagerDuty trigger and resolve with dedup keys matching failure and recovery | 1221 |
| Gap 2: signed webhook | 1222 |
| Gap 2: delivery failures in history and the report; exit codes stated | 1223 |
| Gap 2: secrets through `{{env.NAME}}` and provider secrets | 1202, 1224 |
| Gap 3: heartbeat to a URL the user configures | 1230 |
| Gap 4: location identity in results | 1203 |
| Gap 4: shared store, merged history | 1250, 1215 |
| Gap 4: de-duplication and quorum, no coordinator | 1251, 1252 |
| Gap 5: condition steps in the schema and evaluator | 1241 |
| Gap 5: the importer converts conditions; markers for the rest | 1242, 1243 |
| The audit of other silent drops | 1242 (`ghost-inspector`), 1243, 1244 |
| P8 and D135–D141 | global constraints; 1230 (`ships no default heartbeat URL`); 1260 |
| Provider facts cited or UNCONFIRMED | 1200, 1240, 1220 (G10) |
| Decisions G-1 to G-26 | the "Waits on" column and lines |
| Names | 1261 and the names page |

**Consistency.** No "TBD". Every task lists its tests, dependencies and commit. Every provider figure cites a design
§1.3 key or is in appendix §G with the task that confirms it. A ruling against a G-recommendation changes the briefs
that wait on it before dispatch.
