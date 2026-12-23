---
title: Decision log — phase 3
count: 17
date: 2026-12-10
---

# Decision log — phase 3

These are the decisions about **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration, taken for phase 3: MCP servers and the generated CLI
([phase 3 plan](../07-implementation/phase-3-plan-v1.md)). They continue the numbering of
[decision log — phase 2, close](decision-log-phase-2-close.md), which ends at D128.

D129 records the user's choices of 2026-12-09. D130 and D131 are **proposed** until the user rules. D132–D138 (2026-12-10)
record **stainlex monitor** (F48): the user ruled on building it first, the Slack mode, the scheduler and the fixtures;
the rest is proposed. Each entry says what it costs if wrong.

- **D129** moves the MCP server (F31) and the CLI target (F30) ahead of the Studio, renumbers the later phases, and
  says where each phase 2 carry-over item now lives (the user, 2026-12-09; the renumber and carry-over proposed).
- **D130** adds F47, stainlex's own MCP server (the user, 2026-12-09; the page proposed).
- **D131** gives F31 a minimal local docs index of its own, on which F45 later builds SDKJSON (proposed).
- **D132** admits F48, stainlex monitor, as a phase 3 feature built before M8, as milestones M13–M15 (tasks 900–999)
  (the user, 2026-12-10, on building it first; the rest proposed).
- **D133** allows importing Runscope test definitions, as an exception to the non-goal on other vendors' configs
  (proposed).
- **D134** sets Slack reporting: a compact message per run, an expanded one on failure, plus recovered and missed-run
  messages, through an incoming webhook (the user, 2026-12-10).
- **D135** sets the scheduler: a generated CI workflow plus `monitor daemon` in Docker, no hosted runner (the user,
  2026-12-10).
- **D136** puts monitor scripts in a Deno sandbox with a Runscope-compatible shim, which M8 then reuses (proposed).
- **D137** keeps monitor state in a local state file, persisted by `actions/cache` or a daemon volume (proposed).
- **D138** settles the MCP tension: monitor tools join `stainlex mcp` later as a separate open-world group, outside
  F47 acceptance 5 (proposed).
- **D139** holds that serverless runners in the user's own cloud account (AWS Lambda, Cloudflare Workers, Cloud
  Run) keep P8: stainlex ships bundles and deploy files and the user deploys them (approved by the maintainer,
  2026-12-12).
- **D141** adopts a git-flow branch model (`develop`, `release/x.y`, `hotfix/*`, `main`) and makes `release.yml` lean:
  it publishes on the `v*` tag release-please creates, with no CI gate of its own (the maintainer, 2026-12-15).
- **D142** keeps monitor run history in the user's own store and builds a self-hosted static dashboard from it
  (proposed, 2026-12-15).
- **D143** adds an alert-channel port with email over the user's SMTP, PagerDuty Events v2 and signed webhooks, and
  records every delivery (proposed, 2026-12-15).
- **D144** pings a heartbeat URL the user configures after every run (proposed, 2026-12-15).
- **D145** runs one check directory from several locations that share a store, with a quorum and create-only alert
  claims instead of a coordinator (proposed, 2026-12-15).
- **D146** adds condition steps and makes the Runscope importer leave a marker for everything it cannot convert
  (proposed, 2026-12-15).

---

### D129 — Phase 3 is the MCP server and the CLI; the Studio moves to phase 4

The user's decision (2026-12-09): plan the MCP server and the CLI next, before the Studio and the language server.

**The new phase order** (proposed renumber; [build order](../05-roadmap/build-order.md) changes with it):

| Phase | Was | Now |
|---|---|---|
| 3 | F43 Studio, F44 language server | F30 CLI target, F31 MCP server, F47 stainlex MCP server |
| 4 | F24–F28, F32, F36 | F43 Studio, F44 language server (completes v1.0, which is now phases 1–4) |
| 5 | F29, F30, F31, F33, F45 | F24–F28, F32, F36 |
| 6 | (none) | F29 Terraform, F33 SQL, F45 docs site |

**Why.** F30 and F31 wrap the Go and TypeScript targets, which phase 2 shipped. The build order's reason for putting
them last ("each wraps an SDK target that must already be stable") is met now. F45, which F31 named as a
dependency, is handled by D131.

**The phase 2 carry-over.** D114–D126 and the F-pages' `open_in_later_phase` lists re-owned items "to phase 3".
Proposed: each keeps its owner and moves with the Studio to **phase 4**, except one:

| Item | Source | New phase |
|---|---|---|
| F21's Deno reconnect row, `f14-websocket-browser-reconnect` | D115 | **3** (F31's code tool needs a pinned, seeded Deno) |
| F20 acceptance 4, second half (a stainlex Go edition) | D114 | 4 |
| F22 and F23 writer gaps with no evidence | D116 | 4 |
| F37, F38 and F40 Python and Go matrices | D117 | 4 |
| Success metric M4 | D121 | 4 |
| The config-branch push gap | D123 | 4 |
| hypeman-ts's 73 check 2 rows | D124 | 4 |
| The G2 environment-only parent fix | D125 | 4 |
| CI's archived-spec fetch for parity; the two-OS byte check | D126 | 4 |
| Wire equality for F21 and F23 acceptance 3–4; F46 acceptance 3 on Go and tier B | D108, D111, D112, D120 | 4 |
| The task-490 "owner phase 3, re-check on new evidence" rows | [pending work](../05-roadmap/pending-work.md) | 4 |
| Bun's owner (proposed at the close, no ruling) | phase 2 close | 4 |

**Where the change lands.** M8 task 713 of the [M8 task plan](../07-implementation/phase-3/m8-evidence-plan-v1.md)
changes the phase in each F-page's front-matter and regenerates the key-ownership constant, so the
`Config/NotYetHonoured` messages name the new phases. It updates `later-phase-commands.constant.ts`, the spec index,
the build order, pending work, the phase 2 pages' "phase 3" mentions (by dated note, never by rewriting) and the
agent brain.

**Cost if wrong.** Low. The renumber is mechanical and behind the key-ownership and phase-gate checks; moving a
carry-over item back is one dated note.

### D130 — F47, the stainlex MCP server

The user's decision (2026-12-09): phase 3 also plans an MCP server for stainlex itself, so agents can drive the
generator. The spec page is [F47](../02-spec/f47-stainlex-mcp.md) (proposed). The feature count becomes 47, and
`tools/verify-wiki.py`, the spec index and `CLAUDE.md` follow (M8).

**Proposed rules.** It runs locally over stdio and reads no network (P8). Tools that write do so only to an explicit
output path, dry-run unless the call asks to write, and never write the integrated branch (P5). It adds no pipeline
behaviour: every tool calls the same core the CLI calls (as P8 says of the Studio).

**Cost if wrong.** Low. F47 has no Stainless keys, so it touches no config contract.

### D131 — F31 owns a minimal docs index (proposed)

F31's docs tool searches a docs index built at generation time "from the SDK's SDKJSON" ([F45](../02-spec/f45-docs-site.md)).
F45 depends on the phase 6 targets, and no SDKJSON code exists.

**Proposed.** A new package, `packages/docs-index` (`@stainlex/docs-index`), holds the builder of a deterministic,
local docs index from the SDK model: one record per method with its Markdown, its signature (through the language
profile's `renderApiMdMethodLine`), examples and the method's `mcp` metadata. Core runs it as
`ArtefactKind.docsIndex` and writes it into the MCP package, so the TypeScript target never imports it (the
[M8 design appendix](../07-implementation/phase-3/m8-design-appendix-v1.md) §B.3). F45 later builds SDKJSON on the
same records. F31's `depends_on` drops F45, and F45's page names the docs index as its input. SDKJSON shape compatibility stays UNCONFIRMED, as F45 says.

**Cost if wrong.** Medium. If M8's evidence shows the upstream index format must be matched byte for byte, the
records gain an export step; the package boundary stays.

---

### D132 — F48, stainlex monitor, is admitted and built before M8

Decided 2026-12-10. The user ruled that the monitor is **built first**, ahead of M8; the F-page and the numbering are
proposed. The research is [raw 10](../99-method/raw/10-monitor-research.md); the spec page is F48 (proposed).

- **F48 `stainlex monitor` is a phase 3 feature**, built **before M8** (D129's MCP and CLI work).
- **Its milestones are M13–M15, tasks 900–999.** M13 is evidence and seams; M14 is the runner, import and generate
  lanes; M15 is proof and launch. The feature count becomes 48.
- **It complies with P8.** A monitor runs in the customer's CI or on their server and calls only their own API and
  their own Slack. That is their traffic, not a phone-home, and there is no hosted service or telemetry.
- **A hosted runner is not in scope.** It needs the pending P8 SaaS amendment, so it is a later phase and not part of
  phase 1.
- **Phase 1 has one job: convince Runscope users to switch.** AI management goes through the CLI (`--format json`,
  stable `Monitor/*` diagnostic codes) and an agent guide; MCP tools follow under D138.
- **Fixtures:** synthetic Runscope fixtures now (the user, 2026-12-10). The user's real exports are tested before the
  M15 close.
- **Names, to confirm:** `stainlex monitor`, `monitors/*.monitor.yml`, F48 "stainlex monitor", and the `Monitor/*`
  diagnostic family.
- **Build vs buy (confirmed 2026-12-11):** build standalone; borrow ideas, not code. Gatus, Hurl and runn supply ideas
  only (thresholds, assertion vocabulary, schema validation); no code is copied. See
  [build vs buy](build-vs-buy.md).

**Why.** Runscope is still sold, at 79 to 599 dollars a month, and its users' top complaint is that tests cannot live
in Git ([raw 10](../99-method/raw/10-monitor-research.md) §1.1, §1.5, §1.6). No tool found has a maintained Runscope
importer, and spec-drift monitoring is largely unserved since Optic and Dredd were archived (§2). stainlex already
holds the OpenAPI loader, the SDK model, the value matcher, `IClock` and `IRandom`, and the sync workflow pattern
(§3). F35 puts tests against real APIs out of scope, so the monitor needs a page of its own.

**Cost if wrong.** Medium. M13–M15 delay M8 and the rest of phase 3 by their length. The feature is additive: it adds
a command group and a package set, and changes no generator behaviour, so it can be paused or reordered with one dated
note.

### D133 — Importing Runscope test definitions is allowed (proposed)

The non-goal "do not read other vendors' configs" was written for SDK-generator configs. Importing a Runscope test or
bucket export, or pulling it through the Runscope API with the user's own token (read-only), is allowed. The
non-goal keeps covering SDK-generator configs; `non-goals.md` gets a dated note, never a rewrite.

**Why.** The importer is the first switch reason. The Runscope export shape is documented and its fields are listed in
[raw 10](../99-method/raw/10-monitor-research.md) §1.4. The auth header and the full environment export are
UNCONFIRMED there, and the importer must not guess them.

**Cost if wrong.** Low. The importer is one command; if refused, it is removed with its mapping page, and the check
format stands alone.

### D134 — Slack reporting: compact per run, expanded on failure

The user's decision (2026-12-10).

- **One compact message per run**, covering all its checks (for example `✅ checkout-api · 12/12 passed · p95 840 ms`).
- **An expanded block on failure:** the step, the assertion, expected against actual, and a short response excerpt.
- **A "recovered" message** when a check passes again, and a **"missed runs"** message when the gap exceeds twice the
  interval.
- **A per-check `notify: every-run | failures` switch.**
- **Phase 1 uses an incoming webhook.** A bot token with threads and daily digests is phase 2.

**Why.** Incoming webhooks cannot edit, delete or thread, so a bot token is not needed to meet the ruling; the rate
limit is about one message per second per channel ([raw 10](../99-method/raw/10-monitor-research.md) §2). Postman and
Gatus both send recovery messages, and Checkly reminds until recovery (§2). The content of Runscope's own Slack message
is UNCONFIRMED (§1.3), so this is a design, not a copy.

**Cost if wrong.** Low. The webhook client sits behind a port, so a bot-token client is an adapter swap.

### D135 — Scheduler: a generated CI workflow and a self-hosted daemon

The user's decision (2026-12-10).

- **`stainlex monitor init --ci github`** writes a workflow on the `sync-workflow.yml` pattern (an odd-minute cron,
  `workflow_dispatch`, `concurrency`). A GitLab template follows.
- **`stainlex monitor daemon`** is an in-process scheduler for 1-minute schedules, with no overlapping runs and a
  graceful shutdown. It ships as a Docker image.
- **No hosted runner** (D132).

**Why.** GitHub cron runs at most every 5 minutes, is delayed or dropped under load, and is disabled after 60 days
without activity in a public repo; GitLab schedules also have limits ([raw 10](../99-method/raw/10-monitor-research.md)
§2). Runscope users expect schedules down to 30 or 60 seconds (§1.2). One path alone fails one of the two needs. CI
cron also needs missed-run detection, which D134 provides.

**Cost if wrong.** Medium. Two schedulers mean two test surfaces. Both call the same `run`, so dropping one removes a
wrapper, not the runner.

### D136 — Scripts run in a Deno sandbox with a Runscope-compatible shim (proposed)

- Runscope scripts run in a **Deno sandbox** behind a shim: `request`, `response`, `variables.get/set`, `assert` through
  Chai, and `log`, with the vendored Chai, Moment, CryptoJS and Underscore.
- **The monitor milestone builds this sandbox. It becomes the one that phase 3's M8 tasks 716 and 717 reuse** for the
  F31 code tool, so there is one Deno pin, one seed and one permission policy.
- Permission flags are the boundary; tests assert that a write, a subprocess and a second host are each refused.

**Why.** Users loved scripting most ([raw 10](../99-method/raw/10-monitor-research.md) §1.6); Runscope scripts use a
fixed library set ([raw 10](../99-method/raw/10-monitor-research.md) §1.2), so converting them without a runtime
would drop the feature users value. The Deno sandbox moves ahead of M8 because the monitor is built first (D132).

**Cost if wrong.** Medium. If Deno cannot be pinned and seeded on Windows or offline, scripts import as "needs
attention" and M8's code tool inherits the same problem a milestone earlier, not a new one.

### D137 — State is a local file (proposed)

Run state (the last result per check, for "recovered", and the last run time, for missed-run detection) is a local
file chosen by `--state`. In GitHub Actions it persists through `actions/cache`; the daemon keeps it in a volume.

**Why.** Missed-run detection is the lesson of CI cron ([raw 10](../99-method/raw/10-monitor-research.md) §2). A file
needs no service, which keeps P8, and `IClock` supplies the times (P3).

**Cost if wrong.** Low. A cache can be evicted, which makes one "recovered" or one "missed run" message wrong; a
store behind the same port can replace the file.

### D138 — The MCP tension: monitor tools join `stainlex mcp` later, as a marked group (proposed)

D130 makes F47 (`stainlex mcp`) network-free, and its acceptance 5 runs offline. Monitor tools make network calls to
the customer's API and Slack.

- **Phase 1 of the monitor has no MCP tools.** AI management goes through the CLI and the agent guide
  (`docs/agents/monitor.md`).
- **Later,** monitor tools are added to `stainlex mcp` as a **separately marked group** with `openWorldHint: true`.
  They sit **outside F47 acceptance 5**, which stays an offline check of the original tool set.
- D130's rule for the other tools is unchanged.

**Why.** Checkly, Datadog and Better Stack all ship monitor MCP tools, so agents will expect them
([raw 10](../99-method/raw/10-monitor-research.md) §2), and the group mark lets a client see which tools are
open-world.

**Cost if wrong.** Low. The exception is documented now and built when F47 is; it touches no phase 1 code.

### D139 — Serverless runners in the user's own account keep P8

Dated 2026-12-12; approved by the maintainer on 2026-12-12. M16 lets `stainlex monitor` run on AWS Lambda, Cloudflare
Workers or Google Cloud Run, so the monitor does not share a cloud account with the production it watches ([M16
design](../07-implementation/phase-3/m16-serverless-runners-design-v1.md)).

- Stainlex ships a bundle (`monitor bundle`), deploy files (`monitor init --target`) and an HTTP entry for the
  existing image (`monitor serve`). **The user deploys them with their own credentials.**
- State and reports stay in the user's own S3, D1, R2 or Cloud Storage. Secrets go through each provider's secret
  mechanism, never into a file.
- Stainlex never deploys, holds credentials, hosts a runner or sends telemetry; every request goes to a host the
  user's check names, the user's Slack webhook, or the user's own store.

**Why.** P8 forbids a stainlex-hosted service, not the user's own infrastructure; D135 already runs the monitor in the
user's CI and Docker, and a serverless account is the same kind of place. The user ruled on building the three
runners on 2026-12-12.

**Cost if wrong.** Low. The runners are optional deploy targets over the same check files; removing one removes its
files and adapters and changes nothing else.

### D140 — The name `stainlex` is clear to release

Dated 2026-12-14; reported by the maintainer on 2026-12-14. Closes D10 (R-7) for release 0.1.

- The quick trademark search found no conflicting mark for `stainlex` at the USPTO or the EUIPO.
- The Indian IP office search was not run: the maintainer ruled it unnecessary.

**Why.** R0.1 of the [release 0.1 tasks](../07-implementation/release-0.1/release-0.1-tasks-v1.md) asks for a quick
search before publishing; it blocks only on a conflict, and none was found.

**Cost if wrong.** Medium. A later claim would mean renaming the npm package, the image and the site; nothing is
published under the name until R8 1174.

### D141 — A git-flow branch model, and a lean release

Dated 2026-12-15; ruled by the maintainer on 2026-12-15. Replaces the manual, CI-gated release run of R5.

- **Branches.** Feature and fix branches open PRs into `develop`. At code freeze `release/x.y` is cut from `develop`
  and opens a PR into `main`. `hotfix/*` opens a PR into `main`. `main` takes pull requests only from `release/*`,
  `hotfix/*` and release-please's own `release-please--*` branch.
- **CI.** `ci.yml` runs on pull requests into `main` and `develop`, on pushes to `release/**` and `hotfix/**`, and by
  hand. It is no longer a reusable workflow. The aggregate job `CI` is the required status check.
  *Amended 2026-12-16 by the maintainer, after the 0.1.4 release spawned duplicate runs:* no `push` trigger (a
  push to a branch with a PR ran the pipeline twice); one run per branch, a newer one cancelling the older whatever
  started it; a release-please PR that changes release files only (`tools/ci-change-scope.mjs`) runs the cheap stage
  alone, since `main` already passed every gate; release-please dispatches no CI after creating a release; and
  `cancel-closed-pr.yml` cancels a closed PR's runs.
- **Source branch.** Rulesets cannot restrict a pull request's source branch, so a small required check, `Source
  branch` (`pr-source-branch.yml`), fails a PR into `main` from any other branch.
- **Release.** `release.yml` keeps its name, its job that publishes in the Environment `npm-first-publish` with
  `id-token: write`, and every safety check except the full CI. It starts on the push of the plain tag `v<version>`
  that release-please creates (with a draft Release) when its PR merges into `main`, and by hand for a dry run or a
  rehearsal. A tag push is a real release. The `gate` job is gone: the release's safety is the required `CI` on the
  PR into `main`, which the tagged commit passed. The npm job publishes through trusted publishing only, so the
  script no longer reads `NPM_TOKEN`.
- **Dependabot** targets `develop`.

**Why.** The release ran the full CI a second time on the tag, and a person had to start it. Gating the PR into
`main` runs the same checks once, before the commit exists on `main`, and the tag then publishes by itself.

**Cost if wrong.** Low. The branch rules are repository settings and the workflows are small; reverting means
restoring `gate` and the manual run. A hotfix skips `develop`, so it must be merged back into `develop` after release.

**Amended 2026-12-15.** release-please runs with the built-in `GITHUB_TOKEN`, and GitHub starts no workflow from an
event that token creates. Its release PR would never get the required `CI` and `Source branch` runs, and its `v`
tag would never start `release.yml`. Since `workflow_dispatch` is the one trigger that token may fire,
`release-please.yml` dispatches `ci.yml` and `pr-source-branch.yml` on the release PR's branch, so its head
commit carries the required checks. When it creates a release, it dispatches `release.yml` on the new tag with
`dry-run=false`, and the npm job still waits for the Environment approval. No personal token or GitHub App is
needed.

### D142 — Run history in the user's store, and a self-hosted dashboard (approved 2026-12-15)

Dated 2026-12-15; proposed, pending the maintainer's decisions G-3 to G-8 of the
[M17 design](../07-implementation/phase-3/m17-monitor-gaps-design-v1.md).

- Each run appends an immutable record to a history store the user names (a directory, S3, R2, Cloud Storage or D1),
  partitioned by location and day, and rewrites one rolling summary per location; failed checks keep full detail,
  newest 100 per check. Retention deletes whole days older than `keepDays`.
- `stainlex monitor dashboard` writes a static, self-contained site from that history, viewed from the user's bucket,
  static host or laptop; runners can rebuild it after each run.

**Why.** P8 forbids a stainlex-hosted dashboard, not one the user hosts; static pages need no server, so they work
on every M16 runner and behind private buckets.

**Cost if wrong.** Low. History is opt-in and written after the state and alerts; dropping it removes a port, its
adapters and a command.

### D143 — Alert channels: Slack, email, PagerDuty and signed webhooks (approved 2026-12-15)

Dated 2026-12-15; proposed, pending G-9 to G-15 and G-25.

- An `IAlertChannel` port of which today's Slack messages are one implementation; channels are named in
  `monitors/config.yml` and chosen per check. Email goes through the user's SMTP server; PagerDuty sends trigger on
  failure and resolve on recovery with a stable `dedup_key`; webhooks are signed per Standard Webhooks v1.
- Every delivery is recorded in the report, the history and the HTML report; a failed one fails `monitor run` (exit
  1), is written to stderr, and pings the heartbeat's fail URL.

**Why.** Teams page through PagerDuty and expect email and webhooks; a failed Slack post must leave a trace.

**Cost if wrong.** Low. Each channel is an adapter behind one port.

### D144 — A heartbeat to a URL the user configures (approved 2026-12-15)

Dated 2026-12-15; proposed, pending G-16 and G-17. After every finished run, each runner calls the user's heartbeat
URL (a dead-man's switch such as healthchecks.io, Better Stack or Cronitor), or the user's fail URL when the monitor
itself is impaired. Stainlex ships no default URL and runs no heartbeat service.

**Why.** Missed-run detection needs a run; only an outside service can notice that runs stopped.

**Cost if wrong.** Low. One request per run, opt-in.

### D145 — Several locations without a coordinator (approved 2026-12-15)

Dated 2026-12-15; proposed, pending G-18 to G-21. The user deploys the same checks to several runners, each with
its own `--location` and state, sharing one history store. With `quorum.minFailingLocations` above 1, a location alerts only
when that many fresh locations fail, and only the location whose create-only claim succeeds sends; a coordination
fault makes it alert alone, never stay silent.

**Why.** Runscope users relied on its 19 locations; P8 rules out a stainlex coordinator, and create-only writes in
the user's store are enough to elect one sender per change.

**Cost if wrong.** Medium. Claims add a moving part to alerting; the default (`minFailingLocations: 1`) keeps today's
behaviour, so turning the quorum off is a configuration change.

### D146 — Condition steps, and markers instead of silent drops (approved 2026-12-15)

Dated 2026-12-15; proposed, pending G-22 and G-23. A block step (`if` plus `steps`) runs its steps only when a
comparison holds, evaluated once per attempt with the assertion operators. The Runscope importer converts condition
steps, and every item it cannot convert leaves an `unconverted` marker in the written check file as well as in the
import report.

**Why.** A check file that silently lacks a block of steps misleads its reader; the import report alone is read once.

**Cost if wrong.** Low. The step kind is additive; markers are plain YAML the user deletes.
