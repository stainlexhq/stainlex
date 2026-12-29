---
title: Implementation
---

# Implementation

This folder covers how **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration, is built. Pages are **versioned**: a revision becomes
`-v2` and the earlier version is kept, never overwritten.

| Page | What it covers |
|---|---|
| [Phase 3 plan v2](phase-3-plan-v2.md) | **Current, draft 2026-12-24.** Phase 3 re-planned after M13–M18: common modules (M8 v2, M19 stainlex.yml) first, then M9 MCP server, M10 CLI, M11 `stainlex mcp` and M20 docs site in parallel, M12 close; the dependency graph, lanes and exit criteria. |
| [Phase 3 plan v1](phase-3-plan-v1.md) | Superseded by v2. Phase 3, MCP servers and the generated CLI (D129): the recon, five milestones (M8 evidence and seams, M9 MCP server, M10 CLI target, M11 stainlex MCP server, M12 proof and close), standards, the acceptance coverage table, the decisions to bring the user, and risks. |
| [Phase 3 milestone pages](phase-3/index.md) | The phase 3 milestone designs and task plans. |
| [Phase 4 pages](phase-4/index.md) | The status page ([F50](../02-spec/f50-status-page.md)): the code survey, the design, its shapes, the coverage of Atlassian Statuspage, and the [build plan](phase-4/f50-status-page-plan-v1.md) (M22 to M31, tasks from 1700). Draft 2026-12-28. |
| [Release 0.1](release-0.1/index.md) | The first public release, 0.1.0: the plan, the task plans (tasks 1100-1180) and the release names, ruled by the maintainer 2026-12-14. |
| [Phase 2 plan v1](phase-2-plan-v1.md) | Closed (D127). Phase 2, Python, Go and migration: the recon, four milestones (M4 evidence and seams, M5 targets, M6 workflow, M7 migration and close), standards, the acceptance coverage table, the decisions each design settles, and risks. Approved (D101). Closed and signed off by the user on 2026-12-09 ([D127](../06-decisions/decision-log-phase-2-close.md)). |
| [Phase 2 milestone pages](phase-2/index.md) | The phase 2 milestone designs and task plans. |
| [Phase 1 plan v1](phase-1-plan-v1.md) | Closed (D96). Milestones M0–M3 (walking skeleton, pipeline to spec, runtime contract plus the TypeScript target, close the phase), engineering standards, verification, risks, names awaiting confirmation, and the spec corrections made alongside it. |
| [Phase 1 task plans](phase-1/index.md) | The task-level, test-first plans for M0: foundations (tasks 1–5) and generation (tasks 6–11). |
| [Conventions](conventions/index.md) | Code and naming conventions adopted from Amethyst. They govern the generator's source, not the SDKs it writes. |
| [Architecture v2](architecture-v2.md) | **Current.** Packages and the downward dependency rule, the composition root, the writer registry, the ports, hashes versus cache keys, and the failure modes designed out. |
| [Stack decisions v12](stack-decisions-v12.md) | **Current, draft 2026-12-29.** S29: `axe-core` 4.14.1, a dev dependency that checks the status page (F50) against WCAG 2.2 AA. S1–S28 stay in v2–v11. |
| [Stack decisions v11](stack-decisions-v11.md) | Superseded by v12, which carries it unchanged. S27: `@csstools/css-tokenizer` 4.0.3, and S28: `parse5` 8.1.1, for the check of a team's own CSS and HTML on the status page (F50). S1–S26 stay in v2–v10. |
| [Stack decisions v10](stack-decisions-v10.md) | Superseded by v11, which carries it unchanged. S26: `micromark` 4.0.3 with its GitHub extension for the Markdown of the status page (F50). S1–S25 stay in v2–v9. |
| [Stack decisions v9](stack-decisions-v9.md) | Superseded by v10, which carries it unchanged. S25: `openid-client` 6.9.1 for signing in to the status page's admin (F50), with `jose` 6.3.1 for its tests. S1–S24 stay in v2–v8. |
| [Stack decisions v8](stack-decisions-v8.md) | Superseded by v9, which carries it unchanged. S21a: the MCP SDK split by role (stainlex's own code on v2 `@modelcontextprotocol/server`/`client` 2.6.0, generated servers on v1 1.32.3), the v2 conversion trigger, S22 dropped. |
| [Stack decisions v7](stack-decisions-v7.md) | Draft 2026-12-24. Phase 3 pins: the MCP SDK, the Deno HTTP worker, docs search, and the Go CLI framework. |
| [Stack decisions v6](stack-decisions-v6.md) | The monitor's pins. S17–S20, the monitor's pins (M13, spike 901): Deno 2.9.8 by per-platform SHA-256, the vendored script libraries (`chai` 4.3.8, `moment` 2.29.4, `underscore` 1.13.6, `crypto-js` 4.2.0 since 2026-12-15), `croner` 11.0.1 for cron, and the Ajv finding on OpenAPI 3.0. S1–S16 stay in v2–v5. |
| [Stack decisions v5](stack-decisions-v5.md) | Superseded by v6, which carries S16 unchanged. S16, the baseline test-suite seeds (D106): the TypeScript baselines' jest toolchain at their pinned lockfiles' versions in pnpm's store, and anthropic-sdk-python's `docstring-parser` and `inline-snapshot` in the wheelhouse. S1–S4 and S6–S8 stay in v2, S9–S12 in v3, S5 and S13–S15 in v4. |
| [Stack decisions v4](stack-decisions-v4.md) | Superseded by v5, which carries S5 and S13–S15 unchanged. S5 amended (release-please's file shapes, no release-please dependency) and S13–S15, the M6 repo-workflow stack: web-tree-sitter 0.27.1 with the TypeScript, Python and Go grammars, the in-process npm, PyPI and Go proxy fakes, and esbuild 0.28.2 for the action bundle. S1–S4 and S6–S8 stay in v2, S9–S12 in v3. |
| [Stack decisions v3](stack-decisions-v3.md) | Superseded by v4, which carries S9–S12 unchanged. S9–S12, the phase 2 toolchain: uv, ruff WASM 0.17.3 and pyright 1.1.399, mypy 1.17 (required from 2026-11-14), and Go with gofmt and `go vet`. S1–S8 stay in v2. |
| [Stack decisions v2](stack-decisions-v2.md) | Superseded by v3, which adds S9–S12. S1–S8 remain current and are carried by reference. |
| [Architecture v1](architecture-v1.md) | Superseded by v2. Kept for the record; it used "IR" and "emitter". |
| [Stack decisions v1](stack-decisions-v1.md) | Superseded by v2. Kept for the record. |
