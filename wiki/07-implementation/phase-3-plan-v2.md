---
title: Phase 3 implementation plan (v2)
version: 2
status: draft 2026-12-24, milestone order and decisions ruled overnight by delegation; reconciled after the challenge rounds 2026-12-25; awaiting the maintainer's review
phase: 3
supersedes: phase-3-plan-v1.md (kept unchanged)
---

# Phase 3 implementation plan (v2)

Stainlex is an open-source SDK generator with the full functionality of Stainless and native `stainless.yml`
migration. Phase 3 is **everything an API owner ships around an SDK**: the generated MCP server (F31), the generated
Go CLI (F30), the generated docs site with code samples (F45, F36), stainlex's own MCP server (F47), and the move from
`stainless.yml` to `stainlex.yml` with importers for Stainless, Fern, Speakeasy and Mintlify (D166). The monitor (F48,
M13–M17) and the Postman collection (F49) are phase 3 features already built ahead of this plan.

This page is the overview: milestones, order, the cross-milestone dependency graph, the lane schedule and the exit
criteria. Each milestone's design and task plan is its own page. v1 (2026-12-09) planned M8–M12 before the docs site,
`stainlex.yml` and the P11/P12 principles existed; it was never built.

---

## 1. Scope and the rules every milestone follows

- **Features (D168):** F30, F31, F36, F45, F47 to build; F48, F49 built. The count is 49 features.
- **Principles:** P1–P12, with **P11** (least brain work) and **P12** (know the competition, make leaving easy) new
  for this phase ([principles](../01-principles/principles.md), D164, D165). Every design carries a competitor
  comparison, a migration section and a least-brain-work check.
- **Configuration (D166):** setup reads `stainless.yml` once and writes `stainlex.yml`, a superset; afterwards
  stainlex reads `stainlex.yml`. M19 owns this.
- **Parity first.** Each generated output matches the observed Stainless shape (14 evidence pins, stage 1), then
  adds competitors' extras. The docs extras beyond Stainless are M21 (outline only).
- **M18 obligations** hold for every new target: refusal registry and support-matrix row, diagnostics with `detail`,
  `--skip-unsupported`, the shared field order, targets reading only the SDK model (R56), deterministic offline output,
  and the hosted-name guard.

## 2. Milestones

| Milestone | What | Features | Decisions | Tasks | Design and plan |
|---|---|---|---|---|---|
| **M8 v2** | Common modules: SDK-model and config seams, the writer contract split, the Go naming subpath, the CLI scaffold, the MCP module skeleton, the snippet renderer, SDKJSON and docs search, driver protocols, dependency targets, the release seam, seeds, the renumber | F20, F36, F45 base | D167–D179 | 700–739 | [design](phase-3/m8-common-design-v2.md), [plan](phase-3/m8-common-plan-v2.md) |
| **M19** | `stainlex.yml` and the importers (Stainless, Fern, Speakeasy, Mintlify, ReadMe, OpenAPI Generator, Kiota) | F2, F9, F46 | D180–D189 | 1500–1539 | [design](phase-3/m19-stainlex-config-design-v1.md) |
| **M9 v2** | The generated MCP server (code mode, local docs search, transports, OAuth, Worker, MCPB, Docker) | F31 | D190–D199 | 740–789 | [design](phase-3/m9-mcp-design-v2.md) |
| **M10 v2** | The generated Go CLI (command tree, formats, explore, completion, man pages, GoReleaser) | F30 | D200–D209 | 790–839 | [design](phase-3/m10-cli-design-v2.md) |
| **M11 v2** | `stainlex mcp`: stainlex's own MCP server for agents | F47 | D210–D219 | 840–869 | [design](phase-3/m11-stainlex-mcp-design-v2.md) |
| **M20** | The generated docs site, Astro/Starlight, at Stainless parity, with code samples and `openapi.code_samples` | F45, F36 | D220–D229 | 1540–1599 | [design](phase-3/m20-docs-design-v1.md) |
| **M12 v2** | Proof, parity and close of phase 3 | all | D230–D239 | 870–899 | written after M9–M20 |
| **M21** | Docs extras beyond Stainless (Fern, Speakeasy, Mintlify features) | F45 | — | 1600+ | outline only |

## 3. Order

1. **Stage A — common (M8 v2 and M19, in parallel).** M8 lands the code seams; M19 lands the config file and the
   importers. They share `packages/config` interfaces and the extension constants: M8's tasks 704, 705, 707 and 721
   merge first, M19 rebases. M19 1506 has no M8 dependency.
2. **Stage B — features (M9, M10, M11, M20, in parallel)** on the stage A integration branch, each from the M8 seams
   it names. No feature edits a shared package except through a dated note on the M8 appendix.
3. **Stage C — close (M12 v2)** after every stage B milestone's proof page.
4. **M21** is outlined, not scheduled.

## 4. Cross-milestone dependency graph

Arrows read "needs". Feature milestones depend on M8 and M19 only through the seam tasks named (M8's table is on its
[tasks 2](phase-3/m8-common-plan-tasks-2-v2.md) "Cross-milestone seams").

```
M8 700 (renumber) ──────────────────────────────────────────────────────▶ every milestone's spec pages
M8 734 (writer split, isSdkJsonNeeded) ──▶ 713, 717, 720, 727, 733 ─────▶ M20 1542 (1544 adopts 734)
M8 704–706, 708, 709 (config, MCP model) ──▶ 727 (MCP module skeleton, shared stdio client) ──▶ M9 742, 743; M11 854
M8 705, 707 (CLI model) ──▶ 713 (target-cli), 733 (dependency targets) ──▶ M10 793, 794, 795
M8 711 (Go naming subpath) ──────────────────────────────────────────────▶ M10 792, 794
M8 714 ─▶ 715 ─▶ 716 ─▶ 718 (SDKJSON) ─▶ 719 (docs search) ─▶ 720 (delivery) ─▶ 727; M9 750; M20 1552
M8 722 ─▶ 723 (driver seam and types) ───────────────────────────────────▶ M9 762, M10 817
M8 702 (mcpServerDependencies) ─▶ M9 753, 759   703 ─▶ M10   724 ─▶ M9 747   725 ─▶ M9 757   726 ─▶ M9 761, M10 824, M20 1558
M19 1503, 1504 (stainlex-only key registration) ──▶ M9, M10, M20 keys
M9, M10, M11, M20 proof pages ──▶ M12 v2
```

- **M9** needs M8 702, 704, 706, 708, 709, 715–720, 722–727, 734 (no naming subpath). M9 741 is removed: see M8 727.
- **M10** needs M8 703, 705, 707, 711, 713, 715, 722, 723, 726, 733, 734. M10 790, 791 are removed: see M8 713, 711.
- **M11** needs M8 700 and 727 (the shared stdio client), and stack v8 S21a; nothing from SDKJSON.
- **M20** needs M8 715–721, 726, 734; M20 1545 is removed (see M8 720) and 1544 adopts M8 734.
- **M19** needs nothing from M8 except the shared-file merge order.

## 5. Lane schedule

The maintainer's caps (2026-12-24): **at most 12 parallel lanes, at most 5 heavy** (build, test or parity) at once.
Each lane is its own worktree under `C:/AtoaWorkspace/stainlex/worktrees/`; the controller merges; RAM is checked
before each dispatch; vitest runs with `--maxWorkers=2`.

| Stage | Lanes | Heavy at peak | Notes |
|---|---|---|---|
| A | M8: 7 lanes (A wiki, B config and model, C targets, D snippets, E SDKJSON, F drivers and release, G seeds and CI; H skeletons at the end). M19: up to 5 lanes | 5 (M8 B, C, D, E; M19 one) | M8's E starts when D's heavy peak (714, 715) ends, so heavy never exceeds 5 |
| B | M9: 4 lanes; M10: 3; M11: 2; M20: 3 (12) | 5: M9 2, M10 1, M11 1 (853 and 854 in sequence), M20 1 | each feature plan's own lane table (written against the full cap) runs in waves inside this share; the controller holds the global count |
| C | M12 v2: up to 4 lanes | 3 | parity runs alone |

**Critical path across the phase** (agent hours are each plan's estimate):
1. **Stage A:** M8 714 → 715 → 716 → 718 → 719 → 720 → 727 (about 13 h; 734 and the B chain land beside it). M19's
   path (1507 → … → 1532) runs beside it and is not on the phase path unless it overruns M8.
2. **Stage B:** M9 is the longest chain: M8 727 → 743 → 777 → 747 → 748 → 778 → 749 → 762 → 763 → 773 → 764 → 775 →
   776 (about 16.5 h, 21 h with buffer). M10 (from 707, 711, 713 → … → 832), M20 (from 734 → 1542 → 1546 → 1552 →
   1553 → 1564 → 1568, 1569) and M11 (841 → … → 856) run beside it.
3. **Stage C:** M12 v2 after the last proof page.

## 6. Exit criteria (phase 3 is done when)

1. F30, F31, F36, F45 and F47 are `built` on their F-pages: every acceptance criterion and must-do they own passes.
2. **MCP:** for each MCP evidence fixture's config, the generated `packages/mcp-server` passes `tsc`, lists `execute`
   and `search_docs`, runs a code-tool script under the pinned Deno, and passes the `mcp` conformance driver offline;
   no hosted host in output (guard).
3. **CLI:** the generated CLI passes `go build`, `go vet` and `go test`, and the `cli` conformance driver offline,
   for each CLI fixture with a buildable Go SDK.
4. **Docs:** the generated site passes `astro build` offline; its SDKJSON is read by the pinned docs UI version
   without error; every method page carries the configured languages' snippets.
5. **`stainlex mcp`:** every tool runs against a fixture project offline over stdio; writing tools are dry-run unless
   asked (D130's rules).
6. **`stainlex.yml`:** setup converts each real Stainless fixture config losslessly (round-trip check), and each
   importer's dry run reports every source item in exactly one bucket (M19's acceptance).
7. **No regression:** TypeScript, Python and Go goldens, parity and determinism compares pass unchanged, except
   changes a task names.
8. `pnpm check` is green on Windows on the phase integration tip; `verify-wiki` passes; every proof page lists its
   commands and outputs.
9. The maintainer signs the phase 3 close (M12 v2).

## 7. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| The SDKJSON shape has fields the docs UI needs that no consumer shows | Docs pages render with gaps | M20 renders the pinned docs UI against stainlex's SDKJSON early (its first spike); U-rows on M8 appendix 2 |
| Shared config files between M8 and M19 | Merge conflicts in stage A | Merge order fixed (M8 704, 705, 708 first) |
| Deno and Go seeds on Windows offline | Skeletons fail in CI | S17 is already proven on Windows (monitor); the Go seed reuses `seed-go-modules.mjs` |
| The README move (M8 714) changes shipped bytes | Every SDK changes | Byte-identity gate across all fixtures |
| Twelve lanes on one machine | RAM pressure, flaky heavy runs | Heavy cap 5; RAM check before dispatch; heavy suites alone at the integration tip |

## Related

[Phase 3 plan v1](phase-3-plan-v1.md) (superseded) · [decision log — phase 3, planning pack v2](../06-decisions/decision-log-phase-3-v2.md) ·
[decision log — phase 3, M8](../06-decisions/decision-log-phase-3-m8-v1.md) · [stack decisions v7](stack-decisions-v7.md) ·
[competitor reference](../03-competitor-reference/index.md) · [migration importers overview](../04-migration/migration-importers-overview-v1.md)
