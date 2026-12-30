---
title: Specification index — all 50 features
count: 50
---

# Stainlex specification — all 50 features

Stainlex is an open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. Each feature below has its own self-contained page. Every page lists:

- the exact `stainless.yml` keys and `x-stainless-*` extensions the feature must honour;
- its requirements;
- the Stainless evidence behind it;
- its acceptance criteria.

**New here?** Read [what we are building](../00-orientation/what-we-are-building.md) first, then
[the design principles](../01-principles/principles.md). Those twelve rules constrain every feature on this
page.

**Area** groups features by layer:

| Area | Meaning |
|---|---|
| `core` | The generation pipeline |
| `runtime` | Behaviour inside every generated SDK |
| `target` | One output kind |
| `artefact` | Generated files around the code |
| `workflow` | Repos, releases and CI |
| `platform` | Interfaces and migration |

**Phase** is defined in [build order](../05-roadmap/build-order.md); phases 1–3 together are v1.0.

**Status** doubles as the build tracker. Every page's front-matter carries `status: specified | in-progress | built`.
A feature is `built` when every acceptance criterion and every Must-do the page owns pass; items the page
assigns to another feature or milestone do not hold it back (ruling M74, M1a model plan ledger).
The `in-progress` features are the ones the M0 walking skeleton built in part
([phase 1 plan §3](../07-implementation/phase-1-plan-v1.md)), whose scope table says how much of
each, F8, which M1a started, and F19, which M1b task 37 started. M1a built F1, F2 and F5 (`built`). F2, F3, F4, F6, F7 and F8 end with
an **M1a status** note on what M1a built and what is left, and F42's status note covers M1a too.
F2, F3, F4, F16, F21, F35 and F42 also end with an **M0 status** note on what M0 built and where it
departs from the page; F37's note gives the M0 limit that stands in for it.
At the M1b close (2026-11-04), F6, F7, F8, F11, F13, F19, F21 and F35 end with an **M1b status** note on
what M1b built and what holds the page at `in-progress`, with its owner. No status changed: under
ruling M74 each of them still owns an item for M2 or a later phase.
At the M2c close (2026-11-08), F21, F34 and F35 also end with an **M2c status** note.

At the M2a close (2026-11-07), F10, F11, F12, F13, F16, F18 and F19 end with an M2a status note (F10, F12, F16 and
F18 carry several, one per task). F18 moves from `specified` to `in-progress`: M2a built its raw responses,
platform headers, `fetchOptions` and undocumented requests. None of the seven is `built`: under ruling M74 each
still owns an open item, which its own status note names, and F18's logging (client task 34) is not on this branch.
**Dated note, 2026-11-07 (M2a task 57).** Client task 34 is now merged, so F18's logging is on the branch:
its status notes on the [F18 page](f18-escape-hatches.md) (task 34 and its fix round 1) record it, and
`f18-acceptance-4`, `f18-log-query-api-key` and `f18-log-oauth-token-request` pass. F18 stays `in-progress`.

**M2b close, part 1 (2026-11-07).** F14 (SSE, JSON Lines and WebSockets), F15, F17 and F20 end with a dated **M2b close**
status note: what tasks 67 to 84 built and merged on the M2b branch, and what is still owed with its owner. No status
changed. F14, F15 and F17 have passing acceptance scenarios, but F20's acceptance 1, 2 and 5 are unmet (tasks 85 and 87),
and the rows flip only after task 87's proof run, in part 2 of task 86. The open items are collected in
[M2b close: pending work](../05-roadmap/pending-work-m2b-close.md).

**M2b close, part 2 (2026-11-07, task 87 proof run).** Statuses flipped from the proof run's evidence (`e66d194`:
conformance 117 passed, 0 failed, rows covered 12/12; parity 39 passed, 3 skipped). Under ruling M74:
- **F17 is `built`.** Acceptance 1 to 5 pass, and nothing the page owns is open.
- **F14 is `in-progress`.** Acceptance 1 to 5 pass, but F14 still owns `streamingMethodShape` and `stream_event_model` (M3),
  and the WebSocket upgrade with an OAuth2 401 does not replay the token (M3, F14 and F11).
- **F15 is `in-progress`.** Acceptance 1 to 5 pass, but F15 still owns NDJSON request bodies (M3) and
  `excludedMediaType` and `excludedResponseMediaType` (phase 2). `uploads/f15-acceptance-5` stalls on Bun
  (owner M3, D72).
- **F20 is `in-progress`.** Acceptance 1, 2, 5 and 6 pass. The task 87 report records no evidence for acceptance 3
  and 4, and an enabled writerless target whose inner typos go unreported is owed to M3 (F20). M2b's benchmark is
  deferred to the combined M2c run (OD-48).

**M2c close, part 1 (2026-11-08).** F21, F34 and F35 end with a dated **M2c status** note: what the M2c tasks built on the
`m2c-typescript` branch, each acceptance with its test or scenario id, what is UNCONFIRMED, the kinds re-owned past M2
(OD-60, OD-62), and what stays open with its owner. No status changed under ruling M74:
- **F21 stays `in-progress`.** It still owns acceptance 3 and 4 (M3) and the Bun, Deno and Node 18 runtime gaps (D72).
- **F34 stays `in-progress`.** Acceptance 1 to 6 pass (task 134, OD-73), but `readme.example_types` is still
  `Config/NotYetHonoured` (OD-61.6), as are `streaming.assign_to` and `docs.response_property`.
- **F35 stays `in-progress`.** Acceptance 1 to 5 pass (task 127), but `unsatisfiableComposition` and `testValue` are
  owned by F35 (phase 2).
- **F20 stays `in-progress`.** Checked: its page carries no M2c evidence for acceptance 3 and 4, so nothing changed.
- The F6 note (task 115) and the F7 note (task 116) were checked and are present.

**M3 close, status flips (2026-11-10, task 240, D86).** F3, F4, F6, F7, F10, F12, F13, F16, F18, F19, F34 and F35 are `built`: every acceptance criterion passes and what each still lists is owned by phase 2 or another feature (ruling M74). F42 stays `in-progress` with Acceptance 1 and `lint --watch --format jsonl` in its `open_in_later_phase`. F15, F20 and F21 wait on the CI runtime-matrix record and are unchanged. `python tools/check-phase-gate.py` lists them until they are settled. *Note, 2026-11-10: the matrix was recorded in CI run 4 and these three were settled in round 4, below.*

The proof run and the benchmark are recorded in the [parity gate plan](../07-implementation/phase-1/parity-gate-plan-v1.md)
§15 and the [M1b benchmark page](../07-implementation/phase-1/m1b-benchmark-v1.md). The open items are collected in
[pending work](../05-roadmap/pending-work.md).

The owners are in [M2b close: pending work](../05-roadmap/pending-work-m2b-close.md). F42's M2b note
(`f42-stainlex-cli.md`, task 83) was verified present.

**The spec doubles as the parity checklist.** Each page's `stainless_keys` front-matter names the
Stainless config it is responsible for. The [key mapping](../04-migration/key-mapping.md) points every
documented key at exactly one owning feature.

---

## All features

| # | Feature | Area | Phase | Status |
|---|---|---|---|---|
| **F1** | [OpenAPI ingestion](f01-openapi-ingestion.md) | core | 1 | built |
| **F2** | [Config file and JSON schema](f02-config-file.md) | core | 1 | built |
| **F3** | [Editions and generator pinning](f03-editions.md) | core | 1 | built |
| **F4** | [Diagnostics](f04-diagnostics.md) | core | 1 | built |
| **F5** | [OpenAPI transforms](f05-openapi-transforms.md) | core | 1 | built |
| **F6** | [Resources and methods](f06-resources-and-methods.md) | core | 1 | built |
| **F7** | [Models, naming and normalisation](f07-models-and-naming.md) | core | 1 | built |
| **F8** | [`x-stainless-*` OpenAPI extensions](f08-openapi-extensions.md) | core | 1 | built |
| **F9** | [Config bootstrap (`stainlex init`)](f09-config-bootstrap.md) | core | 2 | built |
| **F10** | [Client options and environments](f10-client-and-environments.md) | runtime | 1 | built |
| **F11** | [Authentication](f11-authentication.md) | runtime | 1 | built |
| **F12** | [Retries, timeouts and idempotency](f12-retries-timeouts-idempotency.md) | runtime | 1 | built |
| **F13** | [Pagination](f13-pagination.md) | runtime | 1 | built |
| **F14** | [Streaming (SSE / JSONL) and WebSockets](f14-streaming-and-websockets.md) | runtime | 1 | built |
| **F15** | [File uploads, multipart and binary responses](f15-file-uploads.md) | runtime | 1 | built |
| **F16** | [Error hierarchy](f16-errors.md) | runtime | 1 | built |
| **F17** | [Webhook verification and unwrap](f17-webhooks.md) | runtime | 1 | built |
| **F18** | [Escape hatches: raw responses, undocumented requests, custom HTTP client, logging, platform headers](f18-escape-hatches.md) | runtime | 1 | built |
| **F19** | [Serialisation and field presence (query, multipart, nullable vs omitted)](f19-serialisation-and-presence.md) | runtime | 1 | built |
| **F20** | [Target contract and conformance suite](f20-target-contract.md) | target | 1 | in-progress |
| **F21** | [TypeScript target](f21-typescript.md) | target | 1 | in-progress |
| **F22** | [Python target](f22-python.md) | target | 2 | built |
| **F23** | [Go target](f23-go.md) | target | 2 | built |
| **F24** | [Java target](f24-java.md) | target | 5 | specified |
| **F25** | [Kotlin target](f25-kotlin.md) | target | 5 | specified |
| **F26** | [Ruby target](f26-ruby.md) | target | 5 | specified |
| **F27** | [PHP target](f27-php.md) | target | 5 | specified |
| **F28** | [C# target](f28-csharp.md) | target | 5 | specified |
| **F29** | [Terraform provider target](f29-terraform.md) | target | 6 | specified |
| **F30** | [CLI target](f30-cli-target.md) | target | 3 | built |
| **F31** | [MCP server](f31-mcp-server.md) | target | 3 | in-progress |
| **F32** | [OpenAPI target (decorated spec)](f32-openapi-target.md) | target | 3 | built |
| **F33** | [SQL target (Postgres extension)](f33-sql-target.md) | target | 6 | specified |
| **F34** | [README, `api.md` and repo scaffolding](f34-readme-and-repo-scaffolding.md) | artefact | 1 | built |
| **F35** | [Generated tests and mock server](f35-tests-and-mock-server.md) | artefact | 1 | built |
| **F36** | [Code samples and docs integrations](f36-code-samples.md) | artefact | 3 | built |
| **F37** | [Repo model and custom-code preservation](f37-custom-code-preservation.md) | workflow | 2 | in-progress |
| **F38** | [Versioning, changelog and release PRs](f38-versioning-and-release.md) | workflow | 2 | in-progress |
| **F39** | [Publishing to registries](f39-publishing.md) | workflow | 2 | in-progress |
| **F40** | [Preview builds, config branches and CI](f40-preview-builds-and-ci.md) | workflow | 2 | in-progress |
| **F41** | [Breaking-change detection](f41-breaking-change-detection.md) | workflow | 2 | in-progress |
| **F42** | [`stainlex` CLI](f42-stainlex-cli.md) | platform | 1 | built |
| **F43** | [Studio (self-hosted)](f43-studio.md) | platform | 4 | specified |
| **F44** | [Language server](f44-language-server.md) | platform | 4 | specified |
| **F45** | [Docs site and API reference](f45-docs-site.md) | platform | 3 | built |
| **F46** | [Stainless migration](f46-stainless-migration.md) | platform | 2 | in-progress |
| **F47** | [stainlex MCP server](f47-stainlex-mcp.md) | platform | 3 | built |
| **F48** | [stainlex monitor](f48-stainlex-monitor.md) | platform | 3 | in-progress |
| **F49** | [Postman collection generation and sync](f49-postman-collection.md) | platform | 3 | built |
| **F50** | [stainlex status page](f50-status-page.md) | platform | 4 | in-progress |

---

## By build phase

The sequencing rationale is in [build order](../05-roadmap/build-order.md).

**D129 note (2026-12-09).** The user moved the MCP server and the CLI ahead of the Studio: phase 3 becomes F30, F31 and
[F47](f47-stainlex-mcp.md) (new, D130), the Studio and language server phase 4, the remaining languages phase 5, and
F29, F33 and F45 phase 6 ([decision log — phase 3](../06-decisions/decision-log-phase-3.md)). The F-pages' `phase:`
front-matter, the table above and the groups below change together in M8, with the generated key-ownership constant
([phase 3 plan](../07-implementation/phase-3-plan-v1.md)). F47 already carries phase 3. [F48](f48-stainlex-monitor.md) joins phase 3 and is built first (D132). [F49](f49-postman-collection.md), Postman collection generation and sync, joins phase 3 on 2026-12-17 (D155).

**D168 note (2026-12-25).** D129 was proposed and never applied. The phase renumber now lands: phase 3 is F30, F31, F36, F45, F47, F48 and F49; phase 4 is F43 and F44; phase 5 is F24–F28 and F32; phase 6 is F29 and F33. F36 and F45 join phase 3 (F31's `depends_on` keeps F45). The feature count is 49. The table above and the groups below follow the F-pages' `phase:` front matter.

**Status count, 2026-12-29.** F31 and F48 move from `specified` to `in-progress`: both ship in 0.4, and each page says what is left (F31: the review of the `execute` sandbox, tasks 749 and 779; F48: the maintainer's real exports, timed walk, 24-hour soak and agent trial). Of the 49 features before F50: 30 `built`, 10 `in-progress` and 9 `specified`. F50 is `specified` too. **2026-12-30:** F50 moves to `in-progress`: its first part is built, and its page lists what is left.

**Note, 2026-12-27 (M10, M20).** F30, F32, F36 and F45 are `built`: their targets ship. F32 joins phase 3, where M20 built it with F36.

**D245 note (2026-12-28, approved 2026-12-29).** [F50](f50-status-page.md), the self-hosted status page fed by the monitor, joins phase 4 and does not hold back v1.0 ([decision log — phase 4, F50](../06-decisions/decision-log-phase-4-f50-v1.md)). The feature count is 50.

**Phase 1 — Foundation and TypeScript** (23 features)
[F1](f01-openapi-ingestion.md) [F2](f02-config-file.md) [F3](f03-editions.md) [F4](f04-diagnostics.md)
[F5](f05-openapi-transforms.md) [F6](f06-resources-and-methods.md) [F7](f07-models-and-naming.md)
[F8](f08-openapi-extensions.md) [F10](f10-client-and-environments.md) [F11](f11-authentication.md)
[F12](f12-retries-timeouts-idempotency.md) [F13](f13-pagination.md) [F14](f14-streaming-and-websockets.md)
[F15](f15-file-uploads.md) [F16](f16-errors.md) [F17](f17-webhooks.md) [F18](f18-escape-hatches.md)
[F19](f19-serialisation-and-presence.md) [F20](f20-target-contract.md) [F21](f21-typescript.md)
[F34](f34-readme-and-repo-scaffolding.md) [F35](f35-tests-and-mock-server.md) [F42](f42-stainlex-cli.md)

Status-note companion pages (dated notes split from the feature page, no status of their own): 
[F14](f14-streaming-and-websockets-status.md) [F21](f21-typescript-status.md) [F23](f23-go-status.md) [F23 dated notes](f23-go-notes.md) [F4 dated notes](f04-diagnostics-notes.md) [F37 dated notes](f37-custom-code-notes.md) [F23 v2 runtime](f23-go-v2-runtime.md) [F7 dated notes](f07-models-and-naming-notes.md) [F11 dated notes](f11-authentication-notes.md) [F22 webhooks](f22-python-webhooks.md) [F22 headers and logging](f22-python-status.md) [F22 scripts and CI](f22-python-scripts.md) [F22 client-core](f22-python-client-core.md) [F22 responses](f22-python-responses.md) [F22 conformance gate](f22-python-conformance.md) [F22 type-check gate](f22-python-typecheck.md) [F22 structural checklist](f22-python-surface.md) [F22 structural checklist, part 2](f22-python-surface-2.md) [F22 after M5a](f22-python-m5a.md) [F22 dated notes](f22-python-notes.md) [F20 dated notes](f20-target-contract-notes.md) [F13 dated notes](f13-pagination-notes.md) [F35](f35-tests-and-mock-server-status.md)

**Phase 2 — Python, Go and migration** (9 features)
[F9](f09-config-bootstrap.md) [F22](f22-python.md) [F23](f23-go.md) [F37](f37-custom-code-preservation.md)
[F38](f38-versioning-and-release.md) [F39](f39-publishing.md) [F40](f40-preview-builds-and-ci.md)
[F41](f41-breaking-change-detection.md) [F46](f46-stainless-migration.md)

**Phase 3 — CLI, MCP, docs, samples and the stainlex tools** (8 features)
[F30](f30-cli-target.md) [F31](f31-mcp-server.md) [F32](f32-openapi-target.md) [F36](f36-code-samples.md) [F45](f45-docs-site.md)
[F47](f47-stainlex-mcp.md) [F48](f48-stainlex-monitor.md) [F49](f49-postman-collection.md)

**Phase 4 — Studio, language server and status page** (3 features). **Phases 1–4 make up v1.0,** without F50 (D245).
[F43](f43-studio.md) [F44](f44-language-server.md) [F50](f50-status-page.md)

**Phase 5 — Remaining SDK languages** (5 features)
[F24](f24-java.md) [F25](f25-kotlin.md) [F26](f26-ruby.md) [F27](f27-php.md) [F28](f28-csharp.md)

**Phase 6 — Terraform and SQL targets** (2 features)
[F29](f29-terraform.md) [F33](f33-sql-target.md)

---

## By area

| Area | Features |
|---|---|
| core | F1–F9 |
| runtime | F10–F19 |
| target | F20–F33 |
| artefact | F34–F36 |
| workflow | F37–F41 |
| platform | F42–F50 |

**M3 close, status flips round 3 (2026-11-10, task 240, D86).** F8, F11 and F14 are `built` under ruling M74: every acceptance criterion passes and what each still lists is owned by phase 2 (F8: carried-only output on Go, Terraform, snippets and examples, `x-stainless-param`; F11: OD-43 `duplicateAuthHeader` lift; F14: `streamingMethodShape`, WebSocket kinds, the 401 replay, and `stream_event_model` as a config input for `stainlex adopt`). F15, F20 and F21 still wait on the CI runtime-matrix record.

**M3 close, status flips round 4 (2026-11-10, task 240, CI run 4, D72, D86).** The runtime matrix is recorded: Node 24, Node 22 and Bun 1.4.4 pass 120/120, Node 18 passes 112/120 (no global `File` or `WebSocket`) and Deno fails 0/120 at driver module resolution. F15 is `built` (acceptance 1 to 5 pass; the Bun stall did not recur; NDJSON and `excludedMediaType` are phase 2). F20 stays `in-progress` with acceptance 4 owned by F23 (phase 2). F21 stays `in-progress` with acceptance 1 (Node 18 and Deno), acceptance 4, `enable_treeshaking` and NDJSON bodies owned by phase 2. `python tools/check-phase-gate.py` reports no problems.

**Phase 1 signed off (2026-11-10, D96).** The user signed off D87 to D96 and the M3 names, and set the generated TypeScript SDK floor at Node 20: F21 acceptance 1 now reads Node 20, Node 22, Deno and Bun, and the runtime matrix runs Node 20 in place of Node 18. No Node 20 run is recorded yet, so that part stays owned by phase 2.

**M7 phase gate note (2026-12-06, task 650).** `python tools/check-phase-gate.py --closing 2` checks every page of phase 2 or earlier: one that is not `built` must list what it still owns, and every owner must be phase 3 or later. No status changed in this task. The pages that are `in-progress` or `specified` and have open work owned by phase 2 or by a task still in flight are exactly what that command prints, and each moves to `built`, or to an owner of phase 3, when its task merges. The phase 3 entries are on the F-pages and listed in [pending work: phase 2](../05-roadmap/pending-work-phase-2.md) §3.

**M4 note (2026-11-10, task 329).** No status flips. The task 308 evidence verdicts are recorded as dated notes on F7, F8, F11, F13, F14, F15, F19, F21 and F37, and the M5 build rows, the M4 ticks and the items owned by "phase 3, re-check on new evidence" are on [pending work: phase 2](../05-roadmap/pending-work-phase-2.md). F22 and F23 stay as they are, as `python tools/check-phase-gate.py` requires.

**M6b note (2026-11-28, task 598).** F37, F38, F39 and F40 move from `specified` to `in-progress`, as F41 did after M6a (task 549, 2026-11-12). Each page ends with a dated note naming the acceptance rows that pass (all on TypeScript; F37 acceptance 4 is phase 3, ON-59) and an `open_in_later_phase` list: config branches reachable from no command (569-W), the Python release version bump (597-P), `release status` and detected breaks (577-B), the `stainlex init` fallback (M7), and Python and Go end to end (task 520). None is `built`. F41 keeps `in-progress`, with two entries closed (see its note of 2026-11-28). F42 stays `built`; its command table and a dated note now match the built commands. The open work is in [pending work: phase 2](../05-roadmap/pending-work-phase-2.md).

**M7 close, status flips (2026-12-08, the user's decisions D114–D123 in [decision log — phase 2, close](../06-decisions/decision-log-phase-2-close.md)).** F22 and F23 are `built` (D116): their writer gaps with no pinned evidence, an operation's `deprecated: true` and the scalar header refusal included, are owned by phase 3. Every other entry this triage touched now names phase 3: F20 acceptance 4's second half (D114), F21's Deno reconnect row (D115; Node 20's two WebSocket rows are the floor, and NDJSON request bodies are written for TypeScript, F15 task 497), the Python and Go matrix of F37, F38 and F40 (D117), F37 and F40's config-branch push gap (D123), and F46 acceptance 3 on the Go fixtures and tier B baselines (D108, D111, D112, D120). F46 acceptance 4 closes on hypeman-ts, lumaai and hypeman-go (D118), and its mapped-clone row was closed by D110. F20, F21, F37, F38, F40 and F46 stay `in-progress`.
