---
title: Phase 3 milestone pages
---

# Phase 3 milestone pages

This folder holds the milestone designs and task plans for phase 3 of **stainlex**, the open-source SDK
generator with the full functionality of Stainless and native `stainless.yml` migration. Phase 3 is MCP servers and
the generated CLI. The phase-level plan is [phase 3 plan v1](../phase-3-plan-v1.md). Each milestone gets a design for
the user's approval, then its task plans.

| Page | What it covers |
|---|---|
| [M8 design v1](m8-design-v1.md) | M8, evidence and seams: build vs buy, the pinned MCP and CLI references, the two observed-output pages, the seams (SDK model, the standalone MCP subpackage, Deno and seeds, docs index, CLI placement, hosted-name guard), the phase renumber, the walking skeletons, and the gate. Draft. |
| [M8 design appendix v1](m8-design-appendix-v1.md) | The M8 overflow: the observed-page checklists (§A), the seam signatures every lane consumes (§B), and the renumber's file list (§C). Draft. |
| [M8 evidence plan v1](m8-evidence-plan-v1.md) | Tasks 700–739: global constraints, review focus, the task index, and the evidence lane. Draft. |
| [M8 evidence plan, tasks 2 v1](m8-evidence-plan-tasks-2-v1.md) | Tasks 700–739 continued: the seams lane, the skeletons and the close, with the self-review. Draft. |
| [M9 MCP server design v1](m9-mcp-design-v1.md) | M9, F31: the generated `packages/mcp-server` (docs tool, local Deno code tool, transports, OAuth, Worker, MCPB, Docker), the MCP conformance driver, the evidence-dependent items M8 settles, and tasks 740–789 outlined. Draft. |
| [M9 MCP server design, tasks v1](m9-mcp-design-tasks-v1.md) | Tasks 740–789 for F31 with sizes and dependencies, the order and the estimate, and the self-review. Draft. |
| [M10 CLI target design v1](m10-cli-design-v1.md) | M10, F30: the generated Go CLI (command tree, input, output formats, pager, explorer, completion and man pages, goreleaser and cask), the CLI conformance driver, the evidence-dependent items, and tasks 790–839 outlined. Draft. |
| [M10 CLI target design, tasks v1](m10-cli-design-tasks-v1.md) | Tasks 790–839 for F30 with sizes and dependencies, the order and the estimate. Draft. |
| [M11 stainlex MCP design v1](m11-stainlex-mcp-design-v1.md) | M11, F47: `stainlex mcp`, its tools and resources, the write rules, and the tests. Draft. |
| [M11 stainlex MCP plan v1](m11-stainlex-mcp-plan-v1.md) | Tasks 840–869 for F47. Draft. |
| [M13 monitor design v1](m13-monitor-design-v1.md) | M13–M15, F48 `stainlex monitor` (built before M8, D132): packages and ports, the check-file format, the run algorithm, Slack, state, scheduling and missed runs, the Runscope import, the Deno sandbox, secrets, tests, acceptance mapping, risks and decisions U-1 to U-9. Draft. |
| [M13 monitor design appendix v1](m13-monitor-design-appendix-v1.md) | The canonical shapes: check-file interfaces and operator semantics (§A), Slack texts as rendered (§B), state, report, JUnit and import-report formats (§C), port and module signatures (§D), the `Monitor/*` rows (§E), the import pipeline and fixtures (§F), workflow templates (§G), code facts (§H), test detail (§I). Draft. |
| [M13 monitor design appendix 2 v1](m13-monitor-design-appendix-2-v1.md) | The run-time shapes (§J: the loader's output, the step and check run contexts, transitions, schedule intervals, kept values) and the amendments to appendix 1 (§K), from the 2026-12-11 pre-flight rulings. Draft. |
| [M13 monitor plan v1](m13-monitor-plan-v1.md) | Tasks 900–999: global constraints, review focus, the task index and order, and M13 (900–911, evidence and seams; 912–916 are on tasks 4). Draft. |
| [M13 monitor plan, tasks 2 v1](m13-monitor-plan-tasks-2-v1.md) | Lane A, the runner, Slack and scheduling (930–945); lane C, generate, explain and the guides (970–973). Draft. |
| [M13 monitor plan, tasks 3 v1](m13-monitor-plan-tasks-3-v1.md) | Lane B, the Runscope import (950–961); M15, proof and launch (980–993); the self-review. Draft. |
| [M13 monitor plan, tasks 4 v1](m13-monitor-plan-tasks-4-v1.md) | The M13 tail (912–916): ports and the core wiring, the HTTP and timer adapters, the CLI group, the walking skeleton and the gate. Draft. |
| [M15 Runscope fidelity v1](m15-runscope-fidelity-v1.md) | Per-fixture import fidelity on the synthetic Runscope fixtures (task 988): counts per test and every manual and changed kind. |
| [M13 monitor names to confirm v1](m13-monitor-names-to-confirm-v1.md) | Every new F48 name with alternatives, for the maintainer to confirm (task 990). Draft. |
| [M15 monitor proof v1](m15-monitor-proof-v1.md) | Each F48 acceptance line with its test, run, commit and date; open items awaiting the user (task 991). Draft. |
| [M16 serverless runners design v1](m16-serverless-runners-design-v1.md) | M16, F48 off the production cloud: AWS Lambda, Cloudflare Workers and Cloud Run runners, the run-once entry and its ports, `monitor bundle`, `monitor init --target`, `monitor serve`, no overlap, state and reports per provider, P8, costs, failure modes, risks and decisions S-1 to S-11. Draft. |
| [M16 serverless runners design appendix v1](m16-serverless-runners-design-appendix-v1.md) | The M16 shapes: signatures (§A), the bundle (§B), stored shapes (§C), deploy-file outlines (§D), the new `Monitor/*` rows (§E), the acceptance tests (§F), the UNCONFIRMED register (§G). Draft. |
| [M16 serverless runners plan v1](m16-serverless-runners-plan-v1.md) | Tasks 1000–1062: global constraints, review focus, the task index and order, and the seams (1000–1012). Draft. |
| [M16 serverless runners plan, tasks 2 v1](m16-serverless-runners-plan-tasks-2-v1.md) | The AWS, Cloudflare and GCP lanes (1020–1043), the docs (1050–1051), the close (1060–1062) and the self-review. Draft. |
| [M16 serverless runners names to confirm v1](m16-serverless-runners-names-to-confirm-v1.md) | Every new M16 name (commands, env vars, slots, diagnostic codes, run path, stores, bundle) with alternatives and a recommendation, for the maintainer to confirm (task 1060). Draft. |
| [F49 Postman design v1](f49-postman-design-v1.md) | F49, Postman collection generation and sync: decisions PC-1 to PC-17 (ruled 2026-12-17) and PC-18 to PC-20 (ruled 2026-12-17, D163), the evidence (the converter, its options, the determinism probe, the Postman API), the `@stainlex/postman` package and its ports, the converter installed into the cache, the generate pipeline (method index, matching, shape, stable IDs). |
| [F49 Postman design, part 2 v1](f49-postman-design-2-v1.md) | Auth and environment files, push (from the generated file, `--create`, client, errors, rate limits, forks), the merge rule, the CI job, tests, risks and the UNCONFIRMED register R-1 to R-11. |
| [F49 Postman plan v1](f49-postman-plan-v1.md) | Tasks 1400–1419: global constraints, review focus, the task index, order and estimate, and the seams (1400–1403, 1418, 1419). |
| [F49 Postman plan, tasks 2 v1](f49-postman-plan-tasks-2-v1.md) | The generate lane (1404–1409), the push lane (1410–1413), the close (1414–1417) and the self-review. |
| [F49 Postman names to confirm v1](f49-postman-names-to-confirm-v1.md) | Every new F49 name (commands, flags, environment variables, files, JSON fields, `Postman/*` codes, package and constants) with alternatives; confirmed 2026-12-17, with the rows that day's rulings added. |
| [F49 converter spike v1](f49-converter-spike-v1.md) | Task 1400: the pinned lock (85 packages, ages, integrity, no install scripts), `npm ci` through a logging proxy, the integrity refusal, the offline load and the determinism probe repeated on four fixtures, with times and sizes. |
| [F49 Postman proof v1](f49-postman-proof-v1.md) | Task 1416: the real-workspace run of `stainlex postman` (setup, generate, create, push, fork and pull), the two defects it found and fixed, and the answers to register R-1 to R-11. |
| [M16 serverless runners proof v1](m16-serverless-runners-proof-v1.md) | Each M16 appendix §F acceptance row with its test, run, commit and date; the Workers CPU measurement; the 2026-12-12 rulings; open items awaiting the maintainer (task 1061). Draft. |
| [M17 monitor gaps design v1](m17-monitor-gaps-design-v1.md) | M17, F48's gaps against hosted monitors: the decisions G-1 to G-26 for the maintainer, the sources, the shared seams (run identity, `config.yml`, the channel port), run history and the dashboard, alert channels. Draft, every choice pending. |
| [M17 monitor gaps design, part 2 v1](m17-monitor-gaps-design-2-v1.md) | The heartbeat, several locations with quorum and claims, condition steps and importer markers with the importer audit, failure modes at target load, security, back-compatibility, tests, risks, D142–D146. Draft. |
| [M17 monitor gaps design appendix v1](m17-monitor-gaps-design-appendix-v1.md) | The M17 shapes: ports and interfaces (§A), `config.yml` (§B), the stored layout (§C), payloads (§D), the new `Monitor/*` rows and acceptance tests (§E), the importer audit (§F), the UNCONFIRMED register (§G). Draft. |
| [M17 monitor gaps plan v1](m17-monitor-gaps-plan-v1.md) | Tasks 1200–1262: global constraints, review focus, the task index with the decisions each waits on, the order and estimate, and the seams (1200–1204). Draft. |
| [M17 monitor gaps plan, tasks 2 v1](m17-monitor-gaps-plan-tasks-2-v1.md) | The history lane (1210–1216), the alerts lane (1220–1224) and the heartbeat (1230). Draft. |
| [M17 monitor gaps plan, tasks 3 v1](m17-monitor-gaps-plan-tasks-3-v1.md) | The conditions lane (1240–1244), the locations lane (1250–1252), the docs and close (1260–1262), and the self-review. Draft. |
| [M17 monitor gaps names to confirm v1](m17-monitor-gaps-names-to-confirm-v1.md) | Every new M17 name (commands, flags, files, variables, YAML keys, report fields, diagnostic codes, code names) with alternatives and a recommendation. Draft, pending the maintainer. |
| [M17 monitor gaps names to confirm v2](m17-monitor-gaps-names-to-confirm-v2.md) | The M17 names as built against v1: each marked as planned, changed or new, with where it lives, and the questions for the maintainer (task 1261). Draft. |
| [M17 monitor gaps proof v1](m17-monitor-gaps-proof-v1.md) | Each appendix §E acceptance test with its spec, commit and run of 2026-12-22, the open decisions, the UNCONFIRMED provider facts and the known gaps that ship (task 1261). Draft. |
| [M17 monitor UI mockups v1](m17-monitor-ui-mockups-v1.md) | Task 1217: static mockups of the dashboard index, a check page and the run report in the website's theme (light and dark, desktop and narrow), their data, screenshots, the accessibility and external-request scans, and the questions for the maintainer. Draft, for approval. |
| [M18 Python and Go gaps design v1](m18-python-go-gaps-design-v1.md) | M18, the Python and Go gaps of the 0.1.3 evaluation: the decisions H-1 to H-26 for the maintainer, the evidence and its gaps, the issue map and order, the 0.1.4 hotfix items, skip-and-warn, user-facing messages, the support matrix. Draft, every choice pending. |
| [M18 Python and Go gaps design, part 2 v1](m18-python-go-gaps-design-2-v1.md) | The Python shapes P1–P8 and the Go shapes G1–G13: root cause, Stainless evidence, design, tests, size. Draft. |
| [M18 Python and Go gaps design, part 3 v1](m18-python-go-gaps-design-3-v1.md) | Python and Go checks in `build`, `diff --breaking` across targets, `init` and config, fidelity with Stainless output, back-compatibility, tests, risks, D147–D154. Draft. |
| [M18 Python and Go gaps design appendix v1](m18-python-go-gaps-design-appendix-v1.md) | The evaluation's findings outside SDK generation with where each belongs (§A), the UNCONFIRMED register (§B), the claim check against the transcripts (§C). Draft. |
| [M18 Python and Go gaps plan v1](m18-python-go-gaps-plan-v1.md) | The 0.1.4 hotfix (tasks 1300–1306), global constraints, review focus, the M18 task index with the decisions each waits on, the order and the estimate. Draft. |
| [M18 Python and Go gaps plan, tasks 2 v1](m18-python-go-gaps-plan-tasks-2-v1.md) | The seams (1310–1315) and the Python lane (1320–1328). Draft. |
| [M18 Python and Go gaps plan, tasks 3 v1](m18-python-go-gaps-plan-tasks-3-v1.md) | The Go lanes (1330–1341), checks (1350–1355), tooling (1360–1366), the close (1370–1373) and the self-review. Draft. |
| [M18 Python and Go gaps plan, tasks 4 v1](m18-python-go-gaps-plan-tasks-4-v1.md) | Pagination completeness (1381–1399): the inventory of what Python and Go v1/v2 write per F13 kind and option, one task per kind per language on the reference SDKs v4 evidence, the rulings PG-1 to PG-9 (2026-12-23), and the maintainer's tasks 1349, 1356, 1357 and 1367. Draft. |
| [M18 Python and Go gaps names to confirm v1](m18-python-go-gaps-names-to-confirm-v1.md) | Every new M18 name (flags, diagnostic codes, output fields, generated SDK names, docs pages and tools) with alternatives and a recommendation. Draft, pending the maintainer. |
| [M18 fidelity against Stainless output v1](m18-fidelity-v1.md) | The method of `tools/measure-fidelity.mjs` and the file and line identity per target and file class; numbers pending the close. Draft. |
