---
title: M20 docs site plan (v1) — constraints, review focus, task index, lanes, and the seam and evidence tasks (1540–1547)
version: 1
status: draft 2026-12-24; written for the rulings D220–D229, pending the maintainer's morning review
milestone: M20
---

# M20 docs site plan

> **For agentic workers:** use superpowers:subagent-driven-development. Each task's brief is its section below or on
> [tasks 2](m20-docs-plan-tasks-2-v1.md). Read the [M20 design](m20-docs-design-v1.md) and its
> [appendix](m20-docs-design-appendix-v1.md) once for context. A brief cites a design section; it never restates it.

**Goal.** `stainlex build` with `targets.docs` writes a working Astro/Starlight site, at Stainless parity, for
petstore-v3, Spotify and Honcho. The site has a page for every endpoint in every enabled language and HTTP, samples
that compile or parse, a `.md` twin for every page, `llms.txt` and Pagefind search. `targets.openapi` writes the
decorated specs with F36 code samples from the same snippets. Stainlex is the open-source SDK generator with the full
functionality of Stainless and native `stainless.yml` migration.

**Spec.** [F45](../../02-spec/f45-docs-site.md), [F36](../../02-spec/f36-code-samples.md),
[F32](../../02-spec/f32-openapi-target.md), [F4](../../02-spec/f04-diagnostics.md),
[F20](../../02-spec/f20-target-contract.md), and the rulings on the
[decision log — phase 3, M20](../../06-decisions/decision-log-phase-3-m20-v1.md). Every task is written for those
rulings. If the maintainer overturns one, the briefs that list it under "Waits on" change before dispatch.

**Cross-milestone.** M20 consumes M8 v2 only through the seams S0–S7 (design §3), which map to M8 tasks 717, 718, 720,
721, 726 and 734. It consumes M19 only through the
key registry (design §4). A brief names the seam, and the controller maps each seam to the M8 v2 or M19 task that
lands it when the plans are reconciled.

**Branches.** An integration branch from `develop`, named by the controller. Lanes stack on it in
`C:/AtoaWorkspace/stainlex/worktrees/<lane>`. Check that a lane is free first.

## Global constraints

- **Engineering standards** ([code conventions](../conventions/code-conventions-v1.md),
  [naming conventions](../conventions/naming-conventions-v1.md)):
  - files at most 300 lines, functions at most 60, complexity at most 8;
  - `I`-prefixed interfaces in `interfaces/`;
  - typed exceptions;
  - no `eslint-disable`;
  - detailed JSDoc.
- **R56.** `packages/targets/docs` and `packages/targets/openapi` import only `@stainlex/sdk-model` and
  `@stainlex/writer-kit`.
- **No Stainless code.** The runtime is written fresh. No `@stainless-api/*` or `@stainless/*` package appears in any
  `package.json`, generated or not. Chamelaion is never quoted.
- **Evidence.** A Stainless shape cites a pin file:line, or is marked UNCONFIRMED with a U-row (appendix F). Castiron
  output is inadmissible.
- **P3.** The generated files are byte-identical across runs. Only `dist/` is outside the claim.
- **P8.** No spec touches the network, and specs fake the check's process runner. e2e installs come from the
  CI-seeded cache (task 1541). Every Astro process runs with `ASTRO_TELEMETRY_DISABLED=1`.
- **P5.** No build writes outside the owned paths, except scaffold files that are absent.
- **No regression.** Every SDK target keeps `ownedPaths: null`. Every existing golden, parity, conformance and
  determinism spec passes unchanged.

## Review focus

Each failure mode is pinned by a named test. A reviewer checks that the test exists and that it fails without the fix.
1. **A user file is overwritten.** `it('never rewrites an existing scaffold file')` (1542),
   `it('keeps a user guide across stainlex docs rebuilds')` (1566).
2. **An SDK target's output changes ownership.** `it('swaps the whole output path when ownedPaths is null')` (1542).
3. **An endpoint has no page.** `it('has a route for every model method in every language')` (1564).
4. **A sample does not compile.** `m20-snippets-compile` (1565).
5. **A closed package sneaks in.** `it('names no @stainless package or hosted host')` (1558, 1564).
6. **A link breaks under `base`.** `it('finds no broken internal link with base /docs')` (1564).
7. **Output stops being deterministic.** The determinism compare (1563).
8. **A target reads config.** `tools/check-file-placement.mjs` on the two new packages (1546, 1556).
9. **Staging leaks into the site.** `it('leaves no staging or backup directory under the site root')` (1542).
10. **The check changes the user's lockfile or phones home.** `it('installs with the frozen lockfile')` and
    `it('sets ASTRO_TELEMETRY_DISABLED for every step')` (1553).

## Task index

| Task | Title | Size | Lane | Depends on | Page |
|---|---|---|---|---|---|
| 1540 | Widen the docs-platform pin to `plugin/` and `stl-docs/` | S | L2 | — | here |
| 1541 | Astro/Starlight spike, version constant, seeded package cache | M | L2 | — | here |
| 1542 | Owned paths and scaffold files in the output writer | L | L1 | M8 734 | here |
| 1543 | Scaffold paths are protected under `--integrate` | M | L1 | 1542 | here |
| 1544 | Adopt M8 734's target contract split | S | L1 | M8 734 | here |
| 1545 | Deleted: the SDKJSON core wiring is M8 720 | — | — | — | here |
| 1546 | `@stainlex/target-docs` package, registration, refusal registry | M | L4 | 1544 | here |
| 1547 | `targets.docs` / `targets.openapi` honoured; the publication model | M | L3 | M8 734 | here |
| 1548 | Runtime: `stainlexDocs()`, routes, sidebar | L | L5 | 1541 | tasks 2 |
| 1549 | Runtime: the page components | L | L6 | 1548, 1570 | tasks 2 |
| 1550 | Runtime: `.md` twins and `llms.txt` | M | L5 | 1548 | tasks 2 |
| 1551 | Runtime: Pagefind filters and language pre-filter, the "not available" page, custom examples | M | L6 | 1549, S5 | tasks 2 |
| 1552 | `DocsWriter.write`: `sdk.json`, the runtime copy, the scaffold | M | L4 | 1542, 1546, M8 718, M8 720 | tasks 2 |
| 1553 | `verify.mjs`, the check commands, the diagnostics reader | M | L7 | 1550, 1552 | tasks 2 |
| 1554 | `Docs/ScaffoldKept` and `Docs/DependencyOutdated` | S | L4 | 1552 | tasks 2 |
| 1555 | `stainlex docs`: build, dev server, rebuild on change | M | L9 | 1552 | tasks 2 |
| 1556 | `@stainlex/target-openapi` (F32) | M | L8 | 1544, 1547, M8 720 | tasks 2 |
| 1557 | `CodeSampleService` (F36) | M | L8 | 1556, 1571, M8 721 | tasks 2 |
| 1558 | The docs runtime and goldens pass M8 726's guard | S | L3 | M8 726 | tasks 2 |
| 1559 | User docs: the `docs` command page and the docs-site guide | M | L10 | 1555 | tasks 2 |
| 1560 | User docs: from Stainless docs, and five hosting guides | S | L10 | 1559 | tasks 2 |
| 1561 | Wiki: F45/F36/F32 notes, key mapping, F4 rows, support matrix | S | L10 | 1546, 1556 | tasks 2 |
| 1562 | Docs fixtures for petstore-v3, Spotify and Honcho | S | L11 | 1547 | tasks 2 |
| 1563 | Goldens of the generated tree, and the determinism compare | M | L11 | 1552, 1562 | tasks 2 |
| 1564 | e2e: `astro build`, every endpoint, twins, `llms.txt`, `base`, no Stainless | L | L11 | 1553, 1562 | tasks 2 |
| 1565 | e2e: every sample compiles or parses | L | L11 | 1553, 1562, S6 | tasks 2 |
| 1566 | e2e: user content survives (P5) | M | L11 | 1555, 1543 | tasks 2 |
| 1567 | F36 and F32 acceptance specs | M | L8 | 1557, 1562 | tasks 2 |
| 1568 | The proof page and the release state | S | L12 | 1564–1567 | tasks 2 |
| 1569 | Final review | S | L12 | 1568 | tasks 2 |
| 1570 | SDKJSON declaration writers for TypeScript, Python and Go | L | L13 | M8 718 | tasks 2 |
| 1571 | `HttpSnippetService.renderPowerShell` (`http.powershell`) | M | L13 | M8 715–718 | tasks 2 |
| 1572 | `HttpDeclarationWriter` (`decls.http`) | M | L13 | 1549, 1570 | tasks 2 |
| 1573 | Defaults and error responses in SDKJSON and on the page | S | L13 | 1572 | tasks 2 |

**Count.** 31 live tasks (1545 deleted): S 9, M 16, L 6.

**Critical path.** M8 734, then 1542, then 1546 (with 1544), then 1552 (which waits on M8 718 and 720), then 1553,
then 1564, then 1568 and 1569. 1570 (after M8 718) feeds 1549 and runs beside the critical path. 1563 (goldens) is off the critical path: 1564 reads no golden (challenge, plan defect
4).

**Seam reconciliation (2026-12-25).**
- The writer split is M8 734, so 1544 shrinks to "adopt 734" (S).
- 1545 is deleted in favour of M8 720.
- 1558 keeps only its scan spec over M8 726's one list.
- 1570 and 1571 are new M20 tasks. 1572 was added on 2026-12-25 (ruling R59), 1573 on 2026-12-26 (ruling R68).

M20 needs M8 715–721, 726 and 734. The runtime lane (1541, 1548, 1549, 1550) runs beside the critical path and joins
at 1553.

## Lanes

At most 12 lanes at once, and at most 5 heavy at once. L13 starts first and L12 last, so they never overlap. The
heavy tasks are 1542, 1563, 1564 and 1565, plus any running the full conformance suite.

| Lane | Tasks, in order | Heavy | Starts when |
|---|---|---|---|
| L1 seams | 1542, 1543, 1544 | 1542 | M8 734 lands |
| L2 evidence | 1540, 1541 | — | at once |
| L3 config | 1547, 1558 | — | M8 734 lands; 1558 after M8 726 |
| L4 docs target | 1546, 1552, 1554 | — | 1544 lands; 1552 waits on M8 718 and 720 |
| L5 runtime A | 1548, 1550 | — | 1541 lands |
| L6 runtime B | 1549, 1551 | — | 1548 and 1570 land; M8 721 available |
| L7 check | 1553 | — | 1550 and 1552 land |
| L8 openapi | 1556, 1557, 1567 | — | 1547 lands |
| L9 command | 1555 | — | 1552 lands |
| L10 user docs | 1559, 1560, 1561 | — | 1555 lands |
| L11 proof | 1562, then 1563, 1564, 1565 and 1566 in parallel | 1563, 1564, 1565 | 1553 lands |
| L12 close | 1568, 1569 | — | L11 and L8 are green |
| L13 seam implementations | 1570, 1571, 1572, 1573 | — | M8 718 lands (1571 needs only the HTTP snippet service) |

The S and M review groups follow the grouping rule: S tasks share one implementer per lane, and S and M tasks share one
reviewer. 1542, 1548, 1549, 1564, 1565 and 1570 each keep their own reviewer, because they are seams or L tasks.
1570 has one reviewer per language.

---

### Task 1540: widen the docs-platform pin (S)
- **Files.** `test/reference/docs-platform-5ae2b1f9/reference.json`: `include` gains
  `^packages/stl-starlight/(plugin|stl-docs)/` with the new `sha256` rows, via the fetcher's pin mode. The existing
  rows stay unchanged.
- **Then.** Close U-1 and U-3 on the appendix with file:line from `plugin/routes/llms.ts`, `plugin/index.ts` and
  `plugin/loadPluginConfig.ts`. Look for webhook nodes and record the result on U-2. Write a dated note under appendix
  F. Never overwrite the v1 rows.
- **Tests.** The reference spec for the pin passes. `pnpm reference:fetch docs-platform-5ae2b1f9` is idempotent.
- **Commit:** `test(reference): pin the docs-platform integration sources`. **Depends on:** —. **Waits on:** D220.

### Task 1541: the Astro/Starlight spike, version constant and seeded cache (M)
- **Files.**
  - `packages/targets/docs/src/constants/docs-site-dependencies.constant.ts`: exact `astro`, `@astrojs/starlight`
    and `sharp` versions, starting from Tiger Data's ranges (`package.json:31,37`) at their latest patch on the spike
    date, plus the runtime's minimums.
  - the seeded package store is **not committed**:
    - `tools/seed-docs-site-cache.mjs` fills it;
    - CI restores it with `actions/cache`, keyed by OS and the hash of `docsSiteDependencies`;
    - a local run seeds it once, online.
  - The constant holds no `sharp`; the scaffold sets `image.service: passthroughImageService()`.
  - The release runbook (task 1561) gains a line: bump `docsSiteDependencies` to the latest Starlight minor on every
    stainlex minor release, and rerun 1564.
  - A throwaway spike site under `test/fixtures/docs/spike/`. It is deleted in 1552.
- **Proves.** Each of U-6 in a 40-line site:
  - `StarlightPage` on an injected route;
  - a plugin's `config:setup` appending a sidebar group;
  - Pagefind indexing an injected page with a `data-pagefind-filter`;
  - `entry.body` for a guide;
  - `import.meta.env.BASE_URL` under `base: '/docs'`;
  - a build with no `sharp` installed;
  - `ASTRO_TELEMETRY_DISABLED=1` plus a deny-all proxy environment: the build makes no request.
- **Tests.** `it('builds the spike site offline from the seeded cache')`, gated as a process spec.
- **Commit:** `test(docs): pin astro and starlight and seed their offline cache`. **Depends on:** —. **Waits on:**
  D220, D222.

### Task 1542: owned paths and scaffold files in the output writer (L, seam)
- **Files.**
  - `packages/writer-kit/src/interfaces/i-scaffold-rule.ts`;
  - `i-output-file.ts` gains `scaffold?`;
  - `services/output-file-writer.service.ts`: `prepare`/`commit` take `ownedPaths`:
    - with `ownedPaths` set, the commit is a staged per-file sync, with staging and backups in the OS temp directory,
      never under the output path;
    - the G41 refusal applies per owned prefix;
    - scaffold files are written only when absent (appendix B);
  - `packages/core/src/services/target-build.service.ts` passes `writer.ownedPaths`, and runs the check after the
    commit when `ownedPaths` is set.
- **Tests.**
  - `it('swaps the whole output path when ownedPaths is null')`, with every existing writer spec unchanged;
  - `it('swaps only the owned prefix and leaves other files alone')`;
  - `it('never rewrites an existing scaffold file')`;
  - `it('skips a scaffold file when an equivalent exists')`;
  - `it('refuses foreign files only under the owned prefix')`;
  - `it('restores the previous owned files on a failed write')`;
  - `it('leaves no staging or backup directory under the site root')`;
  - `it('syncs while a file under the owned prefix is held open')` (Windows; the dev-server case).
- **Commit:** `feat(writer-kit): let a target own part of its output path and scaffold the rest`.
  **Depends on:** M8 734. **Waits on:** D222.

### Task 1543: scaffold paths are protected under `--integrate` (M)
- **Files.** `packages/repo/src/services/generated-commit.service.ts`: `resolveProtectedPaths` adds each scaffold path
  that the branch's previous tree already holds, beside `examples/` (`:64-181`). `IGeneratedCommitRequest` gains
  `scaffoldPaths`. `packages/core/src/services/integration.service.ts` passes them.
- **Tests.**
  - `it('commits a scaffold file the first time')`;
  - `it('keeps an edited scaffold file on the next generated commit')`, which raises `Repo/KeepFileKept` only when the
    generator's text differs;
  - the existing `examples/` specs stay unchanged.
- **Commit:** `feat(repo): protect scaffold files after their first generated commit`. **Depends on:** 1542.
  **Waits on:** D222.

### Task 1544: adopt M8 734's target contract split (S)
- **Files.** None in `writer-kit`: M8 v2 task 734 lands `ITargetWriter`, `ISdkTargetWriter`, `ownedPaths`,
  `isSdkJsonNeeded` and `isSdkTargetWriter`. This task checks the stub non-language writer that 1546 and 1556 need
  against 734's port, and adds one spec.
- **Tests.** `it('builds a writer with no language profile through build')`, using a stub `ITargetWriter` with
  `ownedPaths: ['src/x/']`.
- **Commit:** `test(core): build a target writer that has no language profile`. **Depends on:** M8 734.
  **Waits on:** D222.

### Task 1545: deleted (seam reconciliation, 2026-12-25)
The SDKJSON core wiring is **M8 v2 task 720** (`isSdkJsonNeeded`, `context.sdkJson`). M20's tests that read
`docs.languages` live in 1552 and 1565. The number is not reused.

### Task 1546: `@stainlex/target-docs` package, registration and refusal registry (M)
- **Files.**
  - `packages/targets/docs/` with `package.json`, `src/docs.module.ts` (`createDocsModule`) and
    `src/services/docs.writer.ts`, a preview `DocsWriter` with `ownedPaths: ['src/stainlex/']` and
    `isSdkJsonNeeded()` returning true;
  - `src/constants/docs-refusal-registry.constant.ts` (appendix E);
  - registration in `createTargetModules`;
  - the runtime tree in `apps/action/tools/ship-assets.mjs` and in the CLI pack list;
  - placement rules in `tools/check-file-placement.mjs`.
- **Tests.**
  - `it('registers the docs target as preview')`;
  - `it('lists the docs rows in the support matrix')`;
  - the placement check refuses an `@stainlex/config` import.
- **Commit:** `feat(docs): add the docs target`. **Depends on:** 1544. **Waits on:** D220, D222.

### Task 1547: `targets.docs` and `targets.openapi` honoured; the publication model (M)
- **Files.**
  - `packages/config/src/constants/honoured-keys.constant.ts` and `key-ownership.constant.ts`: `targets.docs.*` (F45)
    and `targets.openapi.*` (F32) move from not-yet-honoured to honoured, with their generic target keys;
  - `openapi.code_samples*` leaves `publishedSpecKeys` when `targets.openapi` is present; otherwise
    `Docs/OpenApiTargetMissing` (appendix D) replaces the 1375 Note;
  - `packages/sdk-model`: `IOpenApiPublicationModel` (appendix B), filled by the model builder;
  - the key registration rows handed to M19 (design §4).
- **Tests.**
  - `it('honours targets.docs with only the generic keys')`;
  - `it('reports Docs/OpenApiTargetMissing with the lines to add')`;
  - Honcho's `code_samples: mintlify` without the target is a Note, still not an Error (the 1375 spec, updated).
- **Commit:** `feat(config): honour the docs and openapi targets`. **Depends on:** M8 734. **Waits on:** D226, D229,
  M19's key registry.
