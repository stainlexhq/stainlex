---
title: M18 Python and Go gaps design, part 3 (v1) — checks in build, diff --breaking, init and config, fidelity, risks
version: 1
status: draft 2026-12-15, every choice pending the maintainer's decisions (design §0)
milestone: M18
---

# M18 Python and Go gaps design, part 3

The third page of the [M18 design](m18-python-go-gaps-design-v1.md): §9–§16. The decisions H-1 to H-26 are on that
page, §0; the shapes are on [part 2](m18-python-go-gaps-design-2-v1.md). Nothing here is decided: each "Recommended
(pending maintainer decision)" waits on the H-row it names.

---

## 9. Checking Python and Go output in `build` (B3, B7, B4, B5, C4)

### 9.1 Problem and seam

`build` prints "Wrote python … no lint or test command was run for this target." (SG `23-build-spotify-py-go.txt`,
lines 280–281), from `apps/cli/src/services/diagnostics-reporter.service.ts:435-437` when `writer.checkCommands` is
empty (`packages/core/src/services/target-build.service.ts:278`). Python and Go declare `[]`
(`python.writer.ts:55`, `go.writer.ts:68`). TypeScript declares `tsc --noEmit` and `jest`
(`typescript.writer.ts:74-87`); `TargetCheckService` runs lint, the README check, then tests
(`target-check.service.ts:55-94`), starting the shipped Prism on a free port when the profile writes
`ArtefactKind.mockSpec` and setting `TEST_API_BASE_URL` (`:137-171`;
`packages/mock-server/src/services/prism.mock-server.ts:50-88`). Ready-made commands exist for post-merge vetting
(`packages/core/src/constants/integrated-tree-check-commands.constant.ts:20-39`: pyright then mypy; `go vet`).

**Design (H-17 (a)).** Python and Go fill `checkCommands` through the same seam. When the toolchain is not found
(`ToolchainNotFoundException`, `check-command-runner.service.ts:219-240`), the build raises one Warning
`Toolchain/NotFound` per target, writes the SDK, and says "not checked" in the summary; it does not fail.

### 9.2 Python (H-18 (a))

- **Environment.** `uv venv` plus `uv pip install -e .[aiohttp] -r requirements-dev.lock` into
  `.stainlex/cache/python-check/<hash of pyproject and lock>`, reused across builds; online on first use, `--offline`
  uses only the cache and fails with `Toolchain/EnvironmentUnavailable` if it is cold. Installing the `aiohttp` extra
  is what clears B5 (§9.4).
- **Commands.** `pyright` (the pinned `1.1.399` from the dev lock, not `PATH`), `mypy` (pinned `1.17`), then `pytest`
  against Prism on `scripts/mock-spec.json` (the Python profile gains `mockSpec`; today neither Python nor Go writes it,
  SG `22-…`).
- **Cost.** The first build installs about 70 packages (SG `28-spotify-py-install.txt`: 69 s); later builds reuse the
  environment.

### 9.3 Go (H-19 (a))

- **Commands.** `go build ./...`, `go vet ./...`, then `go test ./...` against the same Prism, with
  `TEST_API_BASE_URL` set (the generated tests read it, default `localhost:4010`; SG `26-spotify-go-test.txt`: 11
  `--- FAIL` lines, all refused connections).
- **Environment.** `GOFLAGS=-mod=readonly` with the `go.sum` of §3.5 (design 1); the module cache is the user's.
  [F23](../../02-spec/f23-go.md)'s offline Go environment (`tools/seeds/go-environment.json`) applies only in a
  checkout.
- The Go profile writes `mockSpec`.

### 9.4 B4 and B5 — mypy and pyright on `src`

Verified by the M18 research in a Python 3.12 venv on a copy of the evaluation's Spotify SDK:
- **mypy 1.17 with pydantic 2.14.4:** the `model_dump`/`model_dump_json` signature errors (`_models.py:260,322`), the
  missing `httpx_aiohttp` (`_base_client.py:1247`), `_typing.py:26` and four `_files.py` errors. With pydantic 2.11.9 the
  `model_dump` errors go. The `_compat.py` error did not appear under 1.17.
- **pyright 1.1.399:** exactly the two `httpx_aiohttp` errors (missing import; unknown `__init__`).
- **The same pins on I** (Stainless's isaacus SDK) give the same errors: 13 mypy errors including `_compat.py:29` and
  `_models.py:267,338`, and the same two pyright errors.

So these are pydantic drift past 2.12.5 and an uninstalled optional extra, shared with Stainless's own SDKs. The
generated SDK writes no lock file (`constants/pyproject-package-manager.constant.ts:30`, Python target), so a user
resolves the newest pydantic, while the internal gate pins `pydantic==2.12.5` (`tools/seeds/python-wheels.txt:53`).

**Design (H-20 (a)).** Write `requirements-dev.lock`, as A and lumaai do (its exact form is confirmed in task 1310
against A's lock); the check environment (§9.2) installs from it with the `aiohttp` extra. The `_files.py` exclusion
not taking effect on Windows is UNVERIFIED and traced in task 1353.

### 9.5 C4 — conformance from the npm package (H-3 (c), the M18 half)

`tools/seeds/*.json` ship in the tarball as `dist/tree/tools/seeds` (added to the shipped lists of
`apps/cli/tools/bundle-cli.mjs:44-49`). Outside a checkout the drivers build the Python and Go environments the §9.2
way (`uv`, the user's Go and module cache) instead of the seeded `.cache` paths, online on first use. `--offline`
needs a warm cache. The tarball e2e runs all three targets. Without this, conformance from npm stays the hotfix's
refusal.

---

## 10. `diff --breaking` across targets (C5, U2, C9)

### 10.1 How it works today

Two mechanisms, wired in `packages/core/src/diff.wiring.ts:61-96`: a **surface diff** (readers parse the generated
output; `BreakingClassifierService`, `packages/surface/src/services/breaking-classifier.service.ts:43-45`, judges with
each target's `ICompatibilityRules`) and a **baseline compile check** (the base's tests over the new output; tsc,
pyright, or `go vet` plus `go test -run ^$`; `baseline-test-layouts.constant.ts:42-53`). Go is wired
(`diff.wiring.ts:67,80,85`) but no evaluation project exercised it (UNVERIFIED).

### 10.2 C5 — the classifications differ

- **Enum value added** (SC `10g-diff-breaking.txt`): TypeScript calls any type-text change on a non-callable breaking
  (`typescript.compatibility-rules.ts:91-93`), including the request type `PetStatusParam`; Python's `judgeTypeText`
  calls an added `Literal` value additive (`python-type-text.ts:53-55`). A policy difference, not a data one.
- **Response field made nullable** (`10i2-…`): breaking in TypeScript; Python has no entry because its field was
  already `Optional[str] = None`.
- **"Owner → Owner", "int → int"** (`10i`, `10d`): the verdict comes from `isOptional` flipping
  (`typescript.compatibility-rules.ts:106`, `python.compatibility-rules.ts:45`), but the message prints only the type
  text (`surface-change-text.ts:12-13`).
- The IR knows direction (`packages/sdk-model/src/enums/schema-direction.enum.ts`; `ISchemaContext.direction`), the
  surface model does not (`packages/surface/src/interfaces/i-surface-symbol.ts:8-60`).
  [F41](../../02-spec/f41-breaking-change-detection.md)'s ON-29 note leans to "breaking" for that reason.

**Design (H-22 (a)).** Each writer records each public symbol's position (request, response, both) in a small sidecar
written with the output (`.stainlex/surface-positions.json`; the release flow reads git trees,
`release-break-detection.service.ts:99-103`, so the position must travel with the output). One shared policy in
`packages/surface` judges by position: an added enum value is additive in a request position and breaking in a
response position for a closed enum, in every target; a newly nullable field is breaking in a response position; a
newly required parameter is breaking. Each target's rules keep only language facts (a Python `Literal`, a TypeScript
union). The policy table is checked against oasdiff's published rules (task 1360 cites the page and date). The message
names the flip ("optional → required"; "nullable added") (task 1361).

### 10.3 U2's second half and C9

Task 1301 (hotfix) subtracts base errors. Task 1352 pins the type-checker for `--breaking` and `build` alike: the
check environment of §9.2 supplies pyright 1.1.399, so `PATH`'s pyright is no longer used for Python. Task 1354 checks
the test prerequisites first: before any baseline check, import `pytest`, `respx` and `pytest_asyncio` in the check
environment; a missing one is one Error `Toolchain/TestDependencyMissing` naming the package, not 57
`BaselineTestFailed` (SC `10a-diff-breaking-0-envfail.txt`). Remaining baseline failures are grouped per file.

---

## 11. `init`, config and lint (C6, C7, C10–C13)

### 11.1 C7 — `init` writes only TypeScript (H-23 (a))

`initTargets = [typescriptTarget]` (`packages/core/src/constants/init-targets.constant.ts:19`; its comment cites
Python's 12 and Go's 15 Petstore errors). `init --target <name>` (repeatable; default `typescript`) adds each target
and writes its `output_path` (`sdks/<target>`, `init-command.service.ts:296-303`) to `.stainless/workspace.json`.
`docs/cli/commands/init.md` and the config docs gain `output_path` (today only in `workspace-init.md:21-42`).

### 11.2 C11 and C12 — `init` output that fails its own lint

- **Relative server URL.** `auth-guess.service.ts:195-204` keeps `/api/v3` as written; the SDK model then raises
  `Environment/InvalidURL` (`environment-model.service.ts:23-27`). When the spec was read from a URL, `init` resolves
  the relative server against it; from a file, it writes a commented placeholder and a Note asking for the base URL.
- **`Pet2`/`User2`.** Not reproduced (no install in the research worktree). The likely cause is a `$shared` model
  colliding with a resource model (`normalizer.service.ts:368-421`, `findFreeName`). Task 1366 reproduces it and
  closes `$shared` over what it uses (§8.7, design 2).

### 11.3 C6 — `readme_title` for Python and Go

Only `targets.typescript.readme_title` is honoured (`packages/config/src/constants/honoured-keys.constant.ts:457`);
the SDK model reads only it (`readme-model.service.ts:20,32,40-44`); the Python heading is hardcoded
(`packages/artefacts/src/services/python-readme-intro-section.service.ts:24,63`). H's `python.readme_title:
honcho-ai` gives `# honcho-ai API library` and "The honcho-ai library provides convenient access to the Honcho REST
API" (H `README.md:1,6`). **Design.** A per-target title read from `targets.<target>.readme_title` and used in the
heading and the description's subject, for Python and Go. **Tests.** A golden equal to H `README.md:1-8`.

### 11.4 C10 — per-parameter `explode`

The shared IR warns `Parameter/StyleNotHonoured` (`packages/sdk-model/src/services/parameter-serialisation.service.ts:41-58`);
one SDK-wide `query_settings.array_format` decides every array (`:83-85`) in all three targets. Honouring
`explode: true` per parameter means a per-parameter format in the IR and in each target's query serialiser
(TypeScript `qs`, Python's `_qs.py`, Go's `URLQuery`). Stainless's per-parameter behaviour is UNCONFIRMED; task 1364
starts with the evidence and, without it, keeps the Warning and adds a fix naming `query_settings.array_format: repeat`.

### 11.5 C13 — `lint --fix` says what it changed

`lint-fix.service.ts:54-105` applies patches silently (it added `readme: {}`, spec-change FINDINGS bug 4). Each
applied patch prints one line ("added `readme: {}` (Config/DefaultApplied)"), and `--format json` lists them.

---

## 12. Fidelity with real Stainless output (B8, H-24)

Measured on Honcho (MG `16-common-file-compare.txt`: `identical=6 different=101`; `19-diff-stats.txt`: 13,187
differing lines of 20,026), with a config about three months older than the SDK, so a lower bound. The runtime
differs by design (§1.2 of design 1).

**Design (H-24 (a)).** `tools/measure-fidelity.mjs` builds each pinned fixture with its pinned config and spec
(hash-verified, [reference SDKs v2](../../03-stainless-reference/reference-sdks-v2.md) §1) and compares with the pinned
SDK per file class: generated API files (`resources/`, `types/`, `api.md`), runtime (`_*.py`, `internal/`, `core/`),
scaffolding (`pyproject.toml`, `go.mod`, scripts, CI). It reports identical files and identical lines per class, per
target. Task 1371 writes the first numbers to a dated page; a threshold is a later decision once numbers exist.

---

## 13. Back-compatibility

- **Written output that changes:** Go field comments lose a stray trailing `//` (B2); TypeScript declares a named
  interface where it wrote an inline object in a map (P5, if H-16 (a)); Go writes `go.sum`; Python writes
  `requirements-dev.lock` (H-20). Each is reviewed through goldens; none changes a public name except P5's added type.
- **Diagnostics:** message text changes (§5) are not part of P2's public surface; codes are unchanged. JSON gains
  `detail` and `skipped`; existing fields keep their meaning.
- **Exit codes:** unchanged without `--skip-unsupported`, except C8's 2 → 1 for a blocked target (documented).
- **`--breaking`:** verdicts move for TypeScript request-side enum additions (breaking → additive); release notes say so.

## 14. Testing

Every shape task: a golden, a parity expectation where a pin shows the shape, a conformance scenario on the wire, and
the existing parity suites unchanged elsewhere. The checks lane adds process specs that run pyright, mypy, pytest,
`go build`, `go vet` and `go test` against Prism on the Petstore v3, Spotify and Honcho fixtures; these three become
M18's acceptance specs (`m18-acceptance-petstore`, `-spotify`, `-honcho`): each target builds, without
`--skip-unsupported`, and passes its checks. The determinism compare runs on every lane tip.

## 15. Risks

| Risk | Mitigation |
|---|---|
| A shape written by analogy differs from what Stainless would write | task 1310 first; UNCONFIRMED rows listed in the support matrix; parity reruns when a pin appears |
| Online check environments make builds slow or flaky | cached by hash; `--offline`; a missing toolchain is a Warning |
| The position sidecar drifts from the output | written by the same writer pass; a spec compares it with the surface reader's symbols |
| Skip cascades hide most of an SDK | the summary names every skipped member; off by default |
| Two Go lanes collide in shared services | split by file ownership (plan); the controller merges Go A before Go B |

## 16. Decisions to record

D147–D154, all **(proposed)**, on the [decision log — phase 3, M18](../../06-decisions/decision-log-phase-3-m18.md):
D147 the 0.1.4 hotfix (H-1–H-4, H-21); D148 skip-and-warn (H-5–H-8); D149 user-facing diagnostics with detail behind
`--debug` (H-9, H-10); D150 Python and Go checks in `build` (H-17–H-20); D151 unsourced shapes (H-12–H-16); D152 the
generated support matrix (H-11); D153 position-aware breaking changes (H-22); D154 fidelity measured, not targeted
(H-24).
