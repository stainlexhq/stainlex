---
title: F50 status page plan, tasks 2 (v1) — the store, the rules and the page (M23, 1720–1734)
version: 1
status: approved by the user 2026-12-29
milestone: M23
---

# F50 status page plan, tasks 2

Tasks of the [plan][pl] for the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. The plan's rules (§5), gates (§6) and rulings
X-1 to X-11 (§8) apply to every task. Paths: **`S/`** is `packages/status/src/`, **`V/`** `packages/status-server/src/`,
**`N/`** `packages/status-runners/src/`, **`M/`** `packages/monitor/src/`, **`R/`** `packages/monitor-runners/src/`,
**`C/`** `apps/cli/src/`. A bare file name is in the folder of the one before it. A spec sits beside its file.

## M23 — the store, the rules and the page (1720–1734)

### Task 1720: three packages and their seams (M)
- **Goal.** The places exist and the rules about them are checked.
- **Files.** Create `packages/status/`, `packages/status-server/`, `packages/status-runners/` (each `package.json`, two
  `tsconfig` files, `src/index.ts`, `src/*.module.ts`), `S/ports/status-database.port.ts`, `publish-target.port.ts`,
  `status-mailer.port.ts`, `V/ports/dns-lookup.port.ts`, `sign-in-method.port.ts`, `team-alerter.port.ts`,
  `packages/core/src/status.wiring.ts`; change `tools/check-file-placement.mjs` and its spec, `eslint.config.mjs`, the
  root `package.json` and `tsconfig.json`, `wiki/07-implementation/architecture-v2.md` (dated note).
- **Depends on.** 1700.
- **Build.** The package and port tables of [part 1 §3][d1]. Placement rows for `.status-database.ts`,
  `.publish-target.ts`, `.status-mailer.ts`, `.sign-in-method.ts`, `.team-alerter.ts` and `.dns-lookup.ts`. `backUp` is
  a call of `IStatusDatabase` (X-8). A lint rule refuses a `node:` import in `S/` and `V/`, and an import of
  `status-server` in `S/`.
- **Failing tests first.** `it('refuses a node import in the status package')`; `it('refuses a status-server import in
  the status package')`; `it('places each new role noun in services')`.
- **Done when.** `pnpm harness`, `lint`, `typecheck` and `build` pass with three near-empty packages.
- **Risk.** `@stainlex/monitor` has one root export; check here that bundling it for a runtime without `node:` still
  works, as the Workers runner does.

### Task 1721: Preview's diagnostic codes (S)
- **Goal.** Every code Preview raises is in the catalogue.
- **Files.** Change `wiki/02-spec/f04-diagnostics.md`; regenerate
  `packages/diagnostics/src/constants/stainlex-diagnostics.constant.ts`.
- **Depends on.** —
- **Build.** The codes that the [checks page §3][ck] gives to 1721, from [appendix 2 §H][a2], owner F50.
- **Failing tests first.** `it('catalogues Status/EmergencyConflict at Error, owner F50')`; the generator's `--check`.
- **Done when.** `pnpm harness` passes.
- **Risk.** Low. The names are confirmed ([appendix 2 §L][a2]).

### Task 1722: Preview's tables on `node:sqlite` (M)
- **Goal.** A database file that upgrades itself and refuses what it cannot use.
- **Files.** Create `S/constants/schema-step-1.constant.ts`, `S/services/schema-step.service.ts`,
  `S/exceptions/database-unusable.exception.ts`, `S/test-support/status-database-contract.spec-support.ts`,
  `N/services/node-sqlite.status-database.ts`.
- **Depends on.** 1720, 1721.
- **Build.** [Part 1 §4.1][d1] and the SQL of [appendix §A][a1], less the tables of 1785 and 1801. `incident` has
  `teamRemindersJson` from the start (X-4). `backUp` uses the online backup of `node:sqlite`. `node:sqlite` is loaded
  only when a command needs it, so the rest of the CLI still runs on Node 24.0.
- **Failing tests first.** `it('rolls back every statement of a batch when one fails')`; `it('rolls back a failed schema
  step and names the version to return to')`, with `SchemaStepFailed`; `it('refuses Node 24.14 with NodeTooOld')`;
  `it('refuses a file another server has locked')`; `it('refuses a damaged file with DatabaseUnusable')`; `it('keeps a
  committed row after the process is killed')`; `it('gives a whole copy while a write is going on')`.
- **Done when.** The contract suite takes a factory, so the D1 adapter (1846) runs it unchanged.
- **Risk.** `node:sqlite` is a release candidate. Only this one file touches it.

### Task 1723: one rule for every write (M)
- **Goal.** No lost update, no double submit, no change without a log row.
- **Files.** Create `S/services/content-write.service.ts`, `change-log.service.ts`, `lease.service.ts`,
  `S/interfaces/i-content-write.ts`, `i-change-record.ts`, `S/exceptions/edited-meanwhile.exception.ts`.
- **Depends on.** 1722.
- **Build.** [Part 1 §4.2][d1], and the leases of [part 1 §1][d1].
- **Failing tests first.** `it('gives the first result when the same change id comes twice')`; `it('retries by itself
  when something else changed')`; `it('asks the person when the same incident changed, and keeps both texts')`; `it('is
  not disturbed by a write outside the page content')`; `it('lets one of two holders take a lease')`.
- **Done when.** No other service can run a content statement without it.
- **Risk.** Everything stands on this. Its reviewer also reads the SQL.
- **SP rows.** SP-135.

### Task 1724: components, groups and claimed statuses (M)
- **Goal.** A component shows the worst status that anything claims for it.
- **Files.** Create `S/enums/component-status.enum.ts`, `S/interfaces/i-component.ts`, `i-component-group.ts`,
  `S/services/component.service.ts`, `component-status.service.ts`, `overall-status.service.ts`.
- **Depends on.** 1723.
- **Build.** [Part 1 §4.3][d1]; the overall status by Statuspage's rules, cited from [raw 15][r15].
- **Failing tests first.** `it('stays down while a second incident still claims it')`; `it('has exactly one open span
  after any sequence')`, with random sequences; `it('gives the overall status in the documented order')`; `it('keeps an
  archived component in history')`.
- **Done when.** Every change of the shown status closes one span and opens one in the same batch.
- **Risk.** Low.
- **SP rows.** SP-8, SP-9, SP-10, SP-11, SP-12, SP-14, SP-20, SP-24.

### Task 1725: incidents (M)
- **Goal.** Every allowed move of an incident works and every other is refused.
- **Files.** Create `S/enums/incident-state.enum.ts`, `incident-impact.enum.ts`,
  `S/constants/incident-moves.constant.ts`, `S/interfaces/i-incident.ts`, `i-incident-update.ts`,
  `S/services/incident.service.ts`, `incident-impact.service.ts`.
- **Depends on.** 1724.
- **Build.** The incident table of [appendix 2 §I][a2] as data; [part 2 §7][d2].
- **Failing tests first.** `it('refuses every move that is not in the table')`; `it('reopens a resolved incident')`;
  `it('counts a backfilled incident in uptime and tells nobody')`; `it('keeps the old text of an edited update in the
  change log')`; `it('deletes an incident with all its children and keeps its text in the log')`; `it('works out the
  impact as Statuspage documents it')`.
- **Done when.** The move table is the only place that names moves.
- **Risk.** Low.
- **SP rows.** SP-29, SP-30, SP-31, SP-32, SP-33, SP-34, SP-36, SP-37, SP-44.

### Task 1726: planned downtime (M)
- **Goal.** Downtime can be planned, started, extended, finished early and cancelled.
- **Files.** Create `S/constants/downtime-moves.constant.ts`, `S/services/downtime.service.ts`,
  `downtime-overlap.service.ts`, `S/interfaces/i-downtime-steps.ts`.
- **Depends on.** 1725.
- **Build.** The downtime table of [appendix 2 §I][a2]; [part 2 §8.3][d2]. The clock's own moves are 1754.
- **Failing tests first.** `it('refuses every downtime move that is not in the table')`; `it('gives up only its own
  claim at the end')`; `it('shows an overlap and does not refuse it')`; `it('moves the end steps when it is extended')`.
- **Done when.** `cancelled` and `completed` are final.
- **Risk.** Low.
- **SP rows.** SP-52, SP-53, SP-59, SP-60.

### Task 1727: local times (S)
- **Goal.** A typed time means the right moment on every day of the year.
- **Files.** Create `S/services/local-time.service.ts`, `S/interfaces/i-local-time-reading.ts`,
  `S/enums/local-time-problem.enum.ts`.
- **Depends on.** 1720.
- **Build.** [Part 2 §8.1][d2], point 4, with `Intl` only. An offset in the text decides.
- **Failing tests first.** `it('moves a time that does not exist forward by the jump and says so')`; `it('takes the
  first of a time that happens twice and offers the second')`; `it('gives the right end for a window across a clock
  change')`, in four zones, one with a 30-minute change.
- **Done when.** No other file does arithmetic on local times.
- **Risk.** Node's zone data changes; tests use past dates only.

### Task 1728: uptime (M)
- **Goal.** 90 days, months and groups, in Statuspage's formula.
- **Files.** Create `S/services/uptime.service.ts`, `uptime-day.service.ts`, `S/interfaces/i-uptime-day.ts`.
- **Depends on.** 1724, 1727.
- **Build.** [Part 2 §8.4][d2]. A row in `componentDay` wins over that day's spans.
- **Failing tests first.** `it('counts a partial outage at 30 per cent')`; `it('cuts days in the page zone on a 23-hour
  day')`; `it('leaves days before the start date grey')`; `it('works out a group from its components')`; `it('counts
  nothing for maintenance')`.
- **Done when.** The service is pure: spans and days in, figures out.
- **Risk.** Low.
- **SP rows.** SP-23, SP-26, SP-65.

### Task 1729: the public model (M)
- **Goal.** One type lists everything that may be public.
- **Files.** Create `S/interfaces/i-site-model.ts` with its parts, `S/schemas/site-model.schema.ts`,
  `S/services/site-model-mapper.service.ts`, `site-model-text.function.ts`.
- **Depends on.** 1724.
- **Build.** `site.json` of [appendix §F][a1]; [part 1 §5.3][d1]. Never the internal model with fields removed.
- **Failing tests first.** `it('publishes no marked private string from a full database')`; `it('leaves out drafts,
  withdrawn and dismissed incidents')`; `it('gives the same bytes for the same rows')`; `it('refuses a model with a
  newer schema version')`.
- **Done when.** Adding a column to a table cannot change the model.
- **Risk.** This rule keeps secrets off the page. Later tasks that write public files reuse its private-string scan.

### Task 1730: object clients that can publish a site (M)
- **Goal.** The monitor's S3 and Cloud Storage clients can send bytes and cache headers, and list entity tags.
- **Files.** Change `R/interfaces/i-s3-object-client.ts`, `i-s3-put-options.ts`, `i-gcs-object-client.ts`,
  `i-gcs-object-write.ts`, `R/services/aws-sdk.s3-object-client.ts`, `lazy.aws-sdk.s3-object-client.ts`,
  `json-api.gcs-object-client.ts`, `R/index.ts` and the in-memory fakes.
- **Depends on.** —
- **Build.** Today a body is text only, no cache header can be set, and a listing has keys without tags. [Part 1 §5][d1]
  needs all three.
- **Failing tests first.** `it('writes bytes with a cache header and a condition')`; `it('lists keys with their entity
  tags across pages')`; the monitor's own store specs, unchanged.
- **Done when.** The monitor behaves as before.
- **Risk.** Shared with F48, so additions only.

### Task 1731: the folder target and the condition test (M)
- **Goal.** Publish to a folder, and refuse a store that ignores conditions.
- **Files.** Create `N/services/folder.publish-target.ts`, `S/services/store-condition-check.service.ts`,
  `S/test-support/publish-target-contract.spec-support.ts`, `in-memory-publish-target.spec-support.ts`.
- **Depends on.** 1720, 1721.
- **Build.** [Part 1 §5.1][d1], the last two points. HTML files get their folder form as in [appendix §E][a1].
- **Failing tests first.** `it('replaces a file whole, never half')`; `it('refuses a store that ignores If-Match with
  StoreWithoutConditions')`; `it('refuses a store that ignores create-only')`; `it('leaves no probe file behind')`.
- **Done when.** The contract suite runs on the folder and the in-memory target.
- **Risk.** Windows refuses a rename over an open file; the test runs on Windows too.
- **SP rows.** SP-5.

### Task 1732: S3 and Cloud Storage targets (M)
- **Goal.** Publish to any S3-compatible store and to Cloud Storage.
- **Files.** Create `N/services/s3.publish-target.ts`, `gcs.publish-target.ts`, `routing.publish-target.ts`,
  `store-credentials.service.ts`, `N/constants/store-environment.constant.ts`, `N/enums/store-role.enum.ts`; change
  `packages/core/src/services/env.service.ts`.
- **Depends on.** 1730, 1731.
- **Build.** The port over the clients of 1730. One fixed set of variables per store, by its role: page, backup, monitor
  history ([appendix §B][a1], X-1). Types and cache headers from [appendix §E][a1].
- **Failing tests first.** The contract suite on both; `it('stores incidents without an ending as text/html')`;
  `it('names the refusal and never the key')`; `it('opens each store with its own variables')`; `it('uses the standard
  AWS credentials when a store has none of its own')`; `it('refuses half a key pair by the name of the missing
  variable')`; `it('says that Cloud Storage opens only on a Google machine')`.
- **Done when.** Both pass against the fakes, and once by hand against a real bucket the user gives.
- **Risk.** The monitor's own reader ignores a key pair without an endpoint; the status page does not, and the monitor
  stays as it is. `gs://` works on Google's machines only (X-2).
- **SP rows.** SP-148.

### Task 1733: the front page (M)
- **Goal.** The page a reader opens in an outage.
- **Files.** Create `S/services/page-shell.service.ts`, `front-page.service.ts`, `component-list.service.ts`,
  `event-block.service.ts`, `uptime-bar.service.ts`, `S/constants/page-words.constant.ts`, `page-style.constant.ts`.
- **Depends on.** 1728, 1729.
- **Build.** [Part 3 §11][d3]. Every fixed word comes from one table. One SVG per component, as few shapes as days
  allow. Mockups go to the user before the style is final.
- **Failing tests first.** `it('puts an open incident before the components')`; `it('shows a word and a shape with every
  colour')`; `it('escapes hostile names everywhere')`; `it('stays under 100 KB
  compressed and 1 MB raw with 1,100 components')`; `it('opens a
  closed group that has trouble')`; `it('asks no other host for anything')`.
- **Done when.** The page reads well with styles and scripts off.
- **Risk.** Taste. The mockups come first, as task 1217 did for the dashboard.
- **SP rows.** SP-1, SP-21, SP-27, SP-159.

### Task 1734: the other pages and Markdown (M)
- **Goal.** History, months, uptime, one incident, not found.
- **Files.** Create `S/services/history-page.service.ts`, `uptime-page.service.ts`, `incident-page.service.ts`,
  `not-found-page.service.ts`, `incident-markdown.service.ts`.
- **Depends on.** 1733.
- **Build.** [Appendix §E][a1]; [part 3 §11 and §15][d3]. `micromark` and its GitHub extension join `S/`; check licence
  and age first.
- **Failing tests first.** `it('draws raw HTML in Markdown as text')`; `it('keeps only https, http and mailto links')`;
  `it('gives every incident an address that never changes')`; `it('lists a month with nothing in it')`; `it('marks an
  edited update')`.
- **Done when.** Every HTML key of appendix §E is drawn.
- **Risk.** Low.
- **SP rows.** SP-22, SP-35, SP-50, SP-51.

[f50]: ../../02-spec/f50-status-page.md [d1]: f50-status-page-design-v1.md [d2]: f50-status-page-design-2-v1.md [d3]:
f50-status-page-design-3-v1.md [a1]: f50-status-page-design-appendix-v1.md [a2]: f50-status-page-design-appendix-2-v1.md
[pl]: f50-status-page-plan-v1.md [ck]: f50-status-page-plan-checks-v1.md [r15]:
../../99-method/raw/15-statuspage-atlassian-research.md
