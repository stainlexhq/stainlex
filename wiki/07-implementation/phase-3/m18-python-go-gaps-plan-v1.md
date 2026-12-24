---
title: M18 Python and Go gaps plan (v1) — the 0.1.4 hotfix (1300–1307), the task index, order and estimate
version: 1
status: approved 2026-12-15 (decisions H-1 to H-26 ruled, design §0); the hotfix (1300–1307) ships first, then each part ships as it lands
milestone: M18
---

# M18 Python and Go gaps plan

> **For agentic workers:** use superpowers:subagent-driven-development. Each task's brief is its section below or on
> [tasks 2](m18-python-go-gaps-plan-tasks-2-v1.md) (the seams and the Python lane) and
> [tasks 3](m18-python-go-gaps-plan-tasks-3-v1.md) (the Go lanes, checks, tooling, close and self-review). Read the
> [M18 design](m18-python-go-gaps-design-v1.md), [part 2](m18-python-go-gaps-design-2-v1.md) and
> [part 3](m18-python-go-gaps-design-3-v1.md) once for context; a brief cites a design section, never restates it.

**Goal.** Fix every Python and Go SDK-generation issue of the maintainer's 0.1.3 evaluation (2026-12-15): the
user-blocking ones as a 0.1.4 hotfix, the rest as milestone M18, so that Petstore v3, Spotify and Honcho build in
Python and Go, the output is checked in `build`, a no-op `diff --breaking` is clean, and every remaining gap is
visible before build time. Stainlex is the open-source SDK generator with the full functionality of Stainless and
native `stainless.yml` migration.

**Spec.** [F22](../../02-spec/f22-python.md), [F23](../../02-spec/f23-go.md), [F13](../../02-spec/f13-pagination.md),
[F4](../../02-spec/f04-diagnostics.md), [F20](../../02-spec/f20-target-contract.md),
[F35](../../02-spec/f35-tests-and-mock-server.md), [F41](../../02-spec/f41-breaking-change-detection.md),
[F9](../../02-spec/f09-config-bootstrap.md), [F34](../../02-spec/f34-readme-and-repo-scaffolding.md),
[F46](../../02-spec/f46-stainless-migration.md); the proposed D147–D154 on the
[decision log — phase 3, M18](../../06-decisions/decision-log-phase-3-m18.md). **Every task is written for the
recommended option of each H-decision.** A ruling against one changes the briefs that list it under "Waits on" before
dispatch.

**Branches.** The hotfix: `hotfix/0.1.4` from `main`, merged into `main`, then back into `develop` (D141). M18: an
integration branch from `develop`, named by the controller; lanes stack on it in
`C:/AtoaWorkspace/stainlex/worktrees/<lane>` (check a lane is free first).

## Global constraints

- **Phase 2's engineering standards hold** ([code conventions](../conventions/code-conventions-v1.md),
  [naming conventions](../conventions/naming-conventions-v1.md)): file and function limits, ports not globals,
  `I`-prefixed interfaces, typed exceptions, no `eslint-disable`, detailed JSDoc.
- **Evidence.** A shape is written from a pinned Stainless SDK (design §1.3) or marked UNCONFIRMED in code, on its
  F-page and in the support matrix; never invented. Runtime files are written fresh, never copied (M5 standing rule).
- **P3.** Goldens and the determinism compare on every lane tip; `go.sum` and the lock are constants or derived from
  pinned inputs, never resolved at build time.
- **P8.** No network in a spec. The check environments (1350, 1355) are online only on first use and are faked in
  specs; process specs use the seeded caches.
- **No regression.** Every existing golden, parity and conformance spec passes unchanged unless the task names the
  change (design 3 §13).
- **Opt-in.** Without `--skip-unsupported`, `build`'s verdicts and exit codes are 0.1.3's except C8 (task 1314).

## Review focus

Each failure mode is pinned by a named test; a reviewer checks it exists and fails without the fix.
1. **A no-op `--breaking` fails.** `it('reports nothing for diff --breaking HEAD HEAD')` (1301).
2. **A skip is silent.** `it('raises one Unsupported/Skipped per skipped member')` (1313).
3. **A skip cascade leaves a dangling reference.** `it('skips the methods that use a skipped model')` (1313).
4. **A written shape breaks the wire.** Each shape task's conformance case (1320–1336).
5. **Output stops being deterministic.** The determinism compare on each lane tip.
6. **A missing toolchain fails a build.** `it('writes the SDK and warns when go is not found')` (1351).
7. **TS and Python disagree on a break.** `m18-breaking-parity` (1360).
8. **An internal ID reaches a default message.** `it('keeps owners and evidence out of the message')` (1311).

---

## The 0.1.4 hotfix (H-1)

Recommended (pending maintainer decision): six fixes, each S or M, user-blocking, outside the shared seams, with a
failing case to test. The evaluation proposed U1, U2 and U3; U4, B1 and B2 join because each is a one-place fix that
makes generated output fail its own compiler or formatter.

| Task | Fix | Why a hotfix | Size |
|---|---|---|---|
| 1300 | U1 adopt on mature repositories | adoption is the front door for ex-Stainless customers; it fails above ~280 bot commits | S |
| 1301 | U2 no-op `diff --breaking` | the CI gate exits 1 on every run with a current pyright | M |
| 1302 | U3 honest conformance refusal | today an internal error (exit 3) on every Python/Go run from npm | S |
| 1303 | U4 TS cross-resource page item | the one ready target fails its own type-check on a real Stainless config | S |
| 1304 | B1 `go.sum` | `go build` fails on every generated Go SDK | S |
| 1305 | B2 gofmt | every Go SDK with a block description fails `gofmt -l` | S |
| 1306 | release 0.1.4 | — | S |

### Task 1300: adopt reads bounded git output (S)
- **Files.** `packages/repo/src/services/git-history.service.ts` (`listAuthoredCommitsAfter`: `--since=<freeze>`,
  `-n 1`, the date re-checked on the line); `constants/git-command-limits.constant.ts` (`gitListLimitChars`, 8 MB);
  the list readers named in design §3.1 use it.
- **Tests.** A fixture repository with 1,000 bot commits adopts; `it('probes for one bot commit after the freeze')`;
  `it('fails honestly above the list limit')`; the adopt specs unchanged.
- **Commit:** `fix(repo): adopt reads bounded git output on mature repositories`. **Depends on:** —. **Waits on:** H-1, H-4.

### Task 1301: the baseline check reports only new errors (M)
- **Files.** `packages/core/src/services/baseline-compile-check.service.ts` (run on the base output too; subtract by
  file, rule and message); the pyright `--version` read in `baseline-check-invocation.ts`; the `Toolchain/VersionMismatch`
  row on F4 and the regenerated catalogue.
- **Tests.** `it('reports nothing for diff --breaking HEAD HEAD')` with a stub pyright that always reports one error;
  `it('reports an error new in the head')`; `it('warns once when pyright is not the pinned version')`.
- **Commit:** `fix(core): diff --breaking reports only errors the base does not have`. **Depends on:** —.
  **Waits on:** H-1, H-2.

### Task 1302: Python and Go conformance refuse cleanly from the package (S)
- **Files.** `python.conformance-driver.ts`, `go.conformance-driver.ts` (check the seed before any work; a usage
  exception, exit 2, naming the docs page); `docs/cli/commands/conformance.md`; `test/e2e/release-tarball.e2e.spec.ts`
  (Python and Go expect the refusal).
- **Tests.** `it('refuses with exit 2 when the seeds are absent')`; the tarball e2e.
- **Commit:** `fix(conformance): say that Python and Go conformance needs a source checkout`. **Depends on:** —.
  **Waits on:** H-1, H-3.

### Task 1303: TypeScript imports a cross-resource page item (S)
- **Files.** `packages/targets/typescript/src/services/resource-type-declaration.service.ts` (`listUsedModelNames`
  adds `method.pagination.itemType` with the response scope).
- **Tests.** An acceptance spec: a subresource pages over a cousin resource's model and type-checks (the Honcho shape,
  design §3.4).
- **Commit:** `fix(typescript): import the page item model from another resource`. **Depends on:** —. **Waits on:** H-1.

### Task 1304: write `go.sum` (S)
- **Files.** `packages/targets/go/src/constants/go-module-requirements.constant.ts` (`goModuleSums`, the ten lines Y
  and AG commit); `services/go-package-files.service.ts` (write `go.sum`; drop the "no go.sum" comment); the M5 design
  decision 10 gets a dated note on [F23](../../02-spec/f23-go.md).
- **Tests.** `it('has an h1 and a go.mod line for every requirement')`; a Go process spec builds offline with
  `GOFLAGS=-mod=readonly`.
- **Commit:** `fix(go): write go.sum so go build works out of the box`. **Depends on:** —. **Waits on:** H-1, H-21.

### Task 1305: no stray `//` in Go comments (S)
- **Files.** `packages/targets/go/src/services/go-source.service.ts` (`wrapComment` trims trailing blank lines).
- **Tests.** A `|` description in a gofmt-checked process spec fixture; the Go goldens updated for field comments.
- **Commit:** `fix(go): end doc comments without an empty line`. **Depends on:** —. **Waits on:** H-1.

### Task 1307: merge `main` back into `develop` after every release (S)
- **Files.** `.github/workflows/back-merge.yml` (on push to `main`: when `main` has commits `develop` lacks and no
  `main` → `develop` PR is open, open one, then dispatch `ci.yml` on `main`, because a PR opened with the built-in
  `GITHUB_TOKEN` starts no workflow; the same pattern as `release-please.yml`, D141 amendment);
  `tools/back-merge-workflow.spec.ts`; the "After 0.1.3" runbook section (step 7 becomes automatic).
- **Settings (the controller, after merge).** The `develop` ruleset keeps `CI` required but drops "require branches to
  be up to date": a `main` → `develop` PR can never contain `develop`'s newer commits, and `main` must never take
  them. `main`'s ruleset is unchanged.
- **Behaviour.** One open back-merge PR at a time (an open one is reused, not duplicated). Values reach the scripts only
  through `env`. A merge conflict is left to a person, with the PR open and its conflict shown.
- **Tests.** The spec asserts: the trigger is push to `main`; the permissions are `contents: read`,
  `pull-requests: write` and `actions: write`; it opens the PR only when `main` is ahead; it dispatches `ci.yml` on
  `main`; no `${{ }}` inside a `run:` script. actionlint is clean.
- **Commit:** `ci: open a main to develop back-merge PR after each release`. **Depends on:** —. Requested by the
  maintainer on 2026-12-15.

### Task 1306: release 0.1.4 (S)
- **Do.** Merge 1300–1305 and 1307 into `hotfix/0.1.4`; the full CI; open the PR into `main`; after the maintainer merges and
  the tag publishes, the back-merge PR (1307) brings `main` into `develop`. The release notes name each fix and its user effect.
- **Depends on:** 1300–1305, 1307. **On the maintainer:** merging the PR.

---

## Task index (M18)

| Tasks | Lane | Sizes | What | Waits on |
|---|---|---|---|---|
| 1310–1315 | seams | 2 S, 2 M, 2 L | Evidence spike, messages, refusal registry, skip-and-warn, exit codes, Note grouping ([tasks 2](m18-python-go-gaps-plan-tasks-2-v1.md)) | H-5–H-10, H-12 |
| 1320–1328 | python | 5 S, 4 M | P1–P8, `readme_title` ([tasks 2](m18-python-go-gaps-plan-tasks-2-v1.md)) | H-12, H-14–H-16 |
| 1330, 1331, 1334, 1335, 1338 | go-a | 5 M | Path, header, bodies, v1 raw body, v2 rows ([tasks 3](m18-python-go-gaps-plan-tasks-3-v1.md)) | H-12, H-13 |
| 1332, 1333, 1336, 1337, 1339–1341 | go-b | 4 S, 2 M, 1 L | Map response, shared closure, offset page, `enable_v2`, deprecation and README, repo files, credentials ([tasks 3](m18-python-go-gaps-plan-tasks-3-v1.md)) | H-12, H-13 |
| 1350–1355 | checks | 3 S, 2 M, 1 L | Python and Go checks in `build`, pinned pyright, lock, prerequisites, conformance from npm ([tasks 3](m18-python-go-gaps-plan-tasks-3-v1.md)) | H-3, H-17–H-20 |
| 1360–1366 | tooling | 4 S, 2 M, 1 L | Breaking-change policy and messages, `init --target`, relative URL, `explode`, `lint --fix` report, `init` names ([tasks 3](m18-python-go-gaps-plan-tasks-3-v1.md)) | H-22, H-23 |
| 1370–1373 | close | 3 M, gate | Support matrix, fidelity report, names and proof, the gate ([tasks 3](m18-python-go-gaps-plan-tasks-3-v1.md)) | H-11, H-24 |
| 1380–1399; 1349, 1356, 1357, 1367 | seam, python, go, close; python, checks, checks, tooling | 6 S, 16 M, 1 L | Pagination completeness: every F13 kind and option in Python and Go v1/v2, from the [reference SDKs v4](../../03-stainless-reference/reference-sdks-v4.md) pins; Python repository files (1349), `diff --offline` (1356), parity's pinned pyright (1357), README examples of skipped methods (1367) ([tasks 4](m18-python-go-gaps-plan-tasks-4-v1.md)) | PG-1–PG-9 ruled 2026-12-23; RD-1 (1367) |
| 1378, 1379, 1420–1426 | go, close | 6 S, 3 M | Honcho in Go on the v2 surface: page fields with no purpose, paged POST, query beside a body, unknown values, nullable params, nullable response objects and maps, v2 path fields, bodies sent whole, Honcho acceptance ([tasks 5](m18-python-go-gaps-plan-tasks-5-v1.md)) | R37 ruled 2026-12-24 |

**Order (H-25, recommended, pending the maintainer's decision; design §2.4).**
- **Hotfix first**, one lane: 1300–1305 and 1307 in parallel worktrees if slots allow, then 1306.
- **Seams**, one lane: 1310 ∥ 1311; then 1312; then 1313 → 1314 → 1315 beside the lanes (they touch `core`'s
  build and reporter, which the lanes do not).
- **Six lanes from 1312's tip**, one worktree each: python (1320 → 1321 → 1322 → 1323 → 1324 → 1325 → 1326 → 1327 →
  1328); go-a (1330 → 1331 → 1334 → 1335 → 1338); go-b (1337 → 1332 → 1333 → 1341 → 1339 → 1340 → 1336); checks
  (1350 → 1353 → 1352 → 1354; 1351 and 1355 after 1304 has merged back); tooling (1361 → 1360; 1362 → 1363 → 1366;
  1365; 1364). Shape tasks that cite an UNCONFIRMED row start after 1310 reports.
- **Close:** 1370 ∥ 1371 after every lane; 1372; 1373 last. Release 0.2.0 after the seams and 0.3.0 after the gate
  (H-26 (c)).
- **Merging:** go-a before go-b (shared Go services); python and checks touch different packages; tooling touches
  `surface`, `core`'s init and `sdk-model`'s serialiser; the controller merges python, go-a, go-b, checks, tooling in
  that order and the next lane rebases.

**Estimate** (the estimating-build-progress skill: S about 30 min, M about 1 h, L about 1.75 h, the gate about
1.75 h, each with review and a fix round).
- **Hotfix:** 7 tasks (6 S, 1 M), about 4 agent hours of task work; longest chain 1301 → 1306 ≈ 1.5 h, plus the 25%
  buffer: **about 1.5–2 agent hours wall clock**.
- **M18:** 44 tasks (18 S, 20 M, 5 L and the gate), about 39.5 agent hours of task work. Longest chain: 1311 → 1312
  (2.75 h) → the python lane (6.5 h) → 1370 ∥ 1371, 1372, the gate (3.75 h) ≈ 13 h, plus the 25% buffer: **about
  14–20 agent hours wall clock** with six lanes, dominated by the python lane and, if 1310 finds no pins, the
  UNCONFIRMED analogies.
- **Human steps, separate:** ruling on H-1 to H-26 and the names page (about 1.5 h); merging the 0.1.4 PR (about
  15 min); approving 1310's read-only fetches (H-12); approving the two release PRs.
- **2026-12-23 (task 1380):** the maintainer ruled that every pagination kind the config accepts is written by Python
  and Go (both surfaces) in M18; [tasks 4](m18-python-go-gaps-plan-tasks-4-v1.md) adds 1381–1399 (about 12–15 agent
  hours wall clock in two lanes, after 1326 and 1336), waiting on the rulings PG-1 to PG-9.
- **2026-12-23:** PG-1 to PG-9 ruled, each option (a); [tasks 4](m18-python-go-gaps-plan-tasks-4-v1.md) adds the
  maintainer's 1349 (Python repository files), 1356 (`diff --offline`), 1357 (parity's pinned pyright) and 1367 (README
  examples of skipped methods, waiting on RD-1).
