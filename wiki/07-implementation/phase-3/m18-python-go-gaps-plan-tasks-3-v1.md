---
title: M18 Python and Go gaps plan, tasks 3 (v1) — Go lanes, checks, tooling, close, self-review
version: 1
status: draft 2026-12-15, awaiting the maintainer's decisions H-1 to H-26 (design §0)
milestone: M18
---

# M18 Python and Go gaps plan, tasks 3

The Go lanes (1330–1341), the checks lane (1350–1355), the tooling lane (1360–1366), the close (1370–1373) and the
self-review of the [M18 plan](m18-python-go-gaps-plan-v1.md), whose global constraints and review focus apply.
Context: [design 2](m18-python-go-gaps-design-2-v1.md) §8, [design 3](m18-python-go-gaps-design-3-v1.md) §9–§12. Go
paths are under `packages/targets/go/src` unless stated. Every Go shape task covers both surfaces (H-13 (a)) and runs
gofmt and `go vet` on its goldens.

---

## Go lane A (1330, 1331, 1334, 1335, 1338)

### Task 1330: non-string path parameters (M)
- **Files.** `services/go-unwritable-shape-finder.service.ts` (`:370-373`), `services/param-type.service.ts`
  (`:250-252`); `constants/go-method-result.constant.ts` (`%v` for a non-string). Design 2 §8.2.
- **Tests.** Goldens on both surfaces; a conformance fixture with `{id: integer}`; `go-parity-refusals.ts` updated.
- **Commit:** `feat(go): integer path parameters (F23)`. **Depends on:** 1312, 1310. **Waits on:** H-12, H-13.

### Task 1331: header parameters (M)
- **Files.** v1 `isWrittenV1Parameter` and the v1 params struct (L's `header:` field and `opts` prelude); v2: trace
  U-10 and widen `isFieldOfScope` or its cause. Design 2 §8.3.
- **Tests.** Goldens against L `card.go:54-55, 1324` and AG `betafile.go:51`; conformance header scenarios; Petstore
  `pets.delete`.
- **Commit:** `feat(go): header parameters on both surfaces (F23)`. **Depends on:** 1330.

### Task 1334: an array whole body (M)
- **Files.** `constants/go-raw-content.constant.ts` (`:143-146`); the params struct and `MarshalJSON` root-marshal of
  a slice field. Design 2 §8.5.
- **Tests.** `users.create_with_list` golden with `go vet`; an array-body conformance case.
- **Commit:** `feat(go): array request bodies (F23)`. **Depends on:** 1331, 1310. **Waits on:** H-12.

### Task 1335: a v1 raw body with a query (M)
- **Files.** `services/v1-type.service.ts` (`:170`); `constants/go-raw-content.constant.ts` (`:110-111`, Y's form on
  v1). Design 2 §8.4.
- **Tests.** `pets.upload_image` golden on v1; a conformance upload with a query parameter.
- **Commit:** `feat(go): raw bodies with query parameters on v1 (F23, F15)`. **Depends on:** 1334, 1310.
  **Waits on:** H-12.

### Task 1338: the v2-only refusals (M)
- **Do.** Rebuild Petstore v3 and Spotify on v2; trace each design 2 §8.10 row (U-11); `int32` written on v2 as on v1
  (`constants/go-formats.constant.ts:32`); query arrays, a date body parameter, the Spotify responses and the page
  item as each trace shows; a row that needs more than an M becomes a named follow-up on F23.
- **Tests.** Each written row's golden; the two fixtures' v2 refusal list in the Go parity inputs.
- **Commit:** `feat(go): close the v2-only refusals on Petstore and Spotify (F23)`. **Depends on:** 1335.

## Go lane B (1332, 1333, 1336, 1337, 1339–1341)

### Task 1337: `enable_v2` in the wrong place is reported (S)
- **Files.** The undocumented-key report: `targets.go.enable_v2` raises the Warning with a "did you mean
  `options.enable_v2`" fix, after checking the documented place in
  [config reference, targets](../../03-stainless-reference/config-reference-targets.md). Design 2 §8.9.
- **Tests.** `it('warns on targets.go.enable_v2 with a fix')`. **Commit:** `fix(config): report a misplaced
  enable_v2`. **Depends on:** 1312.

### Task 1332: a map response (S)
- **Files.** `services/go-type.service.ts` (`toResponseType` map case), `v1-type.service.ts`,
  `response-type.service.ts`. Design 2 §8.6.
- **Tests.** `store.inventory` golden; a mock round-trip. **Commit:** `feat(go): map responses (F23)`.
  **Depends on:** 1337, 1310. **Waits on:** H-12.

### Task 1333: `$shared` closed over what it uses (M)
- **Files.** `packages/sdk-model` model validation: `Model/SharedUsesUnshared` (Error) with a patch moving the used
  models to `$shared`; its F4 row; `services/shared-file.service.ts` message replaced by the lint row. Design 2 §8.7.
- **Tests.** A config lint spec with the patch; `lint --fix` makes Petstore's tuned config build Go.
- **Commit:** `feat(sdk-model): shared models may use only shared models (F7)`. **Depends on:** 1332.

### Task 1341: trace the Go client credentials refusal (S)
- **Do.** Reproduce SG `06`'s "7 operation(s) require credentials that no client option supplies" (U-12); write the
  cause on F23 and either fix it (S) or open a sized follow-up row there.
- **Commit:** `fix(go): <per the trace>` or `docs(wiki): Go credentials refusal traced (F23)`. **Depends on:** 1333.

### Task 1339: deprecation and README examples (M)
- **Files.** The Go method and field writers (`// Deprecated:` as L writes it, cited); the Go README sections take
  the `readme.example_requests` method as TypeScript does. Design 2 §8.11.
- **Tests.** A deprecated-method golden; a README golden with an example request.
- **Commit:** `feat(go): deprecation comments and README examples (F23, F34)`. **Depends on:** 1341.

### Task 1340: Go repository files (S)
- **Files.** `CONTRIBUTING.md`, `SECURITY.md`, `CODEOWNERS`, `MIGRATION.md` from the pinned Go repos' files (each
  cited); the profile's written artefacts. **Tests.** Goldens. **Commit:** `feat(go): the repository files (F23,
  F34)`. **Depends on:** 1339.

### Task 1336: offset pagination (L)
- **Files.** `services/v1-pagination-scheme.service.ts` (`:130-160`), `pagination-scheme.service.ts` (`:232,238`);
  `OffsetPage[T]` and `OffsetPageAutoPager[T]` in the pagination package (named from the config scheme); F13 and F23
  dated notes. Design 2 §8.8.
- **Tests.** The F13 offset conformance scenarios on both surfaces; goldens; go parity; the Spotify fixture builds Go.
- **Commit:** `feat(go): offset pagination (F23, F13)`. **Depends on:** 1340, 1310. **Waits on:** H-12.

---

## Checks lane (1350–1355)

### Task 1350: Python checks in `build` (L)
- **Files.** `python.writer.ts` (`checkCommands`: pyright, mypy, pytest); the Python profile writes `mockSpec`; a
  check-environment service (`uv`, cached by the hash of `pyproject.toml` and the lock, `--offline`);
  `Toolchain/EnvironmentUnavailable` on F4. Design 3 §9.1–§9.2.
- **Tests.** `it('writes the SDK and warns when uv is not found')`; a process spec on the seeded caches: Petstore,
  Spotify and Honcho pass pyright, mypy and pytest against Prism; the summary no longer says "no lint or test".
- **Commit:** `feat(python): type-check and test the output in build (F22, F35)`. **Depends on:** 1312.
  **Waits on:** H-17, H-18.

### Task 1353: the Python dev lock (S)
- **Files.** `constants/pyproject-package-manager.constant.ts` (`requirements-dev.lock` in A's form, per 1310); trace
  U-15. Design 3 §9.4.
- **Tests.** A lock golden; mypy under the lock is clean on the Spotify fixture.
- **Commit:** `feat(python): write requirements-dev.lock (F22)`. **Depends on:** 1350, 1310. **Waits on:** H-20.

### Task 1352: `--breaking` uses the pinned type-checker (S)
- **Files.** `packages/core/src/services/baseline-check-invocation.ts` (Python's pyright from the check environment,
  not `PATH`). Design 3 §10.3.
- **Tests.** `it('uses the environment pyright when PATH has another')`. **Commit:** `fix(core): diff --breaking
  type-checks with the pinned pyright (F41)`. **Depends on:** 1353.

### Task 1354: `--breaking` checks its prerequisites (S)
- **Files.** The baseline check: import `pytest`, `respx`, `pytest_asyncio` first; `Toolchain/TestDependencyMissing`
  on F4; failures grouped per file. Design 3 §10.3.
- **Tests.** `it('raises one error for a missing pytest')`; `it('groups failures per file')`.
- **Commit:** `feat(core): diff --breaking checks its test dependencies first (F41)`. **Depends on:** 1352.

### Task 1351: Go checks in `build` (M)
- **Files.** `go.writer.ts` (`checkCommands`: `go build`, `go vet`, `go test` with `ToolchainKind.go`); the Go profile
  writes `mockSpec`; `GOFLAGS=-mod=readonly`. Design 3 §9.3.
- **Tests.** `it('writes the SDK and warns when go is not found')`; a process spec: Spotify and Petstore pass `go test`
  against Prism. **Commit:** `feat(go): build, vet and test the output in build (F23, F35)`.
  **Depends on:** 1304 merged back, 1312. **Waits on:** H-17, H-19.

### Task 1355: conformance from the npm package (M)
- **Files.** `apps/cli/tools/bundle-cli.mjs` (ship `tools/seeds`); the drivers build environments outside a checkout
  (design 3 §9.5); the tarball e2e runs all three targets; 1302's refusal kept for a cold `--offline` cache.
- **Tests.** The tarball e2e; `it('builds the environment outside a checkout')` with a fake runner.
- **Commit:** `feat(conformance): Python and Go conformance from the package (F20)`. **Depends on:** 1350, 1351.
  **Waits on:** H-3.

---

## Tooling lane (1360–1366)

### Task 1361: breaking messages name the change (S)
- **Files.** `packages/surface` `surface-change-text.ts` ("optional → required", "nullable added"). Design 3 §10.2.
- **Tests.** The `10d` and `10i` cases. **Commit:** `fix(surface): name the optionality change (F41)`.
  **Depends on:** 1312.

### Task 1360: one position-aware breaking policy (L)
- **Files.** Each writer writes `.stainlex/surface-positions.json`; `ISurfaceSymbol` gains `position`; a shared policy
  in `packages/surface`; the TypeScript, Python and Go rules keep language facts only; F41 dated note with oasdiff's
  rules cited (URL and date). Design 3 §10.2.
- **Tests.** `m18-breaking-parity`: the SC `10a`–`10i` changes give one verdict per change across TypeScript, Python
  and Go; a Go `--breaking` run (U-18); `it('matches the sidecar to the reader symbols')`.
- **Commit:** `feat(surface): judge breaking changes by position in every target (F41)`. **Depends on:** 1361.
  **Waits on:** H-22.

### Task 1362: `init --target` (M)
- **Files.** `packages/core/src/constants/init-targets.constant.ts`; `init.wiring.ts`; `init-command.service.ts`
  (`output_path` per target into `.stainless/workspace.json`); `apps/cli` the option; `docs/cli/commands/init.md` and
  the config docs (`output_path`). Design 3 §11.1.
- **Tests.** `it('writes python and go with their output paths')`; the default stays TypeScript.
- **Commit:** `feat(init): choose the targets (F9)`. **Depends on:** 1312. **Waits on:** H-23.

### Task 1363: `init` resolves a relative server URL (S)
- **Files.** `auth-guess.service.ts` (`:195-204`). Design 3 §11.2.
- **Tests.** An `init` spec on Petstore v3 read from a URL and from a file; `init` then `lint` exit 0 on the URL case.
- **Commit:** `fix(init): resolve a relative server URL (F9)`. **Depends on:** 1362.

### Task 1366: `init` names and `$shared` closure (S)
- **Do.** Reproduce `Pet2`/`User2` (U-14) on Petstore v3; keep `$shared` closed over what it uses; no numbered names
  from `init`'s own collisions.
- **Tests.** An `init` spec: no `Pet2`, and `lint` raises no `Model/SharedUsesUnshared`.
- **Commit:** `fix(init): no self-made name collisions (F9)`. **Depends on:** 1363, 1333 merged.

### Task 1365: `lint --fix` reports what it changed (S)
- **Files.** `lint-fix.service.ts`; the reporter (one line per patch; JSON `applied`). Design 3 §11.5.
- **Tests.** `it('prints each applied patch')`. **Commit:** `feat(lint): say what --fix changed (F4)`.
  **Depends on:** 1313 merged.

### Task 1364: per-parameter `explode` (M)
- **Do.** Look for Stainless evidence (U-17). With it: a per-parameter array format in
  `parameter-serialisation.service.ts` and each target's query serialiser. Without it: keep the Warning and add a fix
  naming `query_settings.array_format: repeat`. Design 3 §11.4.
- **Tests.** `findByTags` sends `tags=a&tags=b` (with evidence) or the fix is offered (without).
- **Commit:** `feat(sdk-model): …` per the outcome (F19). **Depends on:** 1312.

---

## Close (1370–1373)

### Task 1370: the support matrix (M)
- **Files.** `tools/generate-support-matrix.mjs` (`--check`); `docs/targets/support-matrix.md`; the docs index; CI
  runs `--check`. Design §6.2.
- **Tests.** `--check` fails on a registry change without a regenerated page. **Commit:** `docs(targets): a
  generated support matrix (F20)`. **Depends on:** every lane. **Waits on:** H-11.

### Task 1371: the fidelity report (M)
- **Files.** `tools/measure-fidelity.mjs`; `wiki/07-implementation/phase-3/m18-fidelity-v1.md` with the first
  numbers per target and file class (and its index row). Design 3 §12.
- **Tests.** The script's spec on a two-file fixture. **Commit:** `docs(wiki): M18 fidelity against Stainless output`.
  **Depends on:** every lane. **Waits on:** H-24.

### Task 1372: names, F-pages and proof (M)
- **Do.** Apply the names page's rulings; dated notes on F4, F9, F13, F20, F22, F23, F34, F35, F41 and F46; a proof
  page `m18-proof-v1.md` listing each issue with its test, commit and date. **Depends on:** 1370, 1371.

### Task 1373: the gate (gate)
- **Do.** The full CI; the three acceptance specs (Petstore v3, Spotify, Honcho build and pass their checks in Python
  and Go without `--skip-unsupported`); the determinism compare; `python tools/verify-wiki.py`.
- **Depends on:** 1372.

---

## Self-review

| Requirement or design section | Tasks |
|---|---|
| U1–U4, B1, B2 as a hotfix | 1300–1306 |
| U5 / C1 skip-and-warn; C8 exit codes | 1313, 1314 |
| C2 messages, detail behind `--debug`, Note volume | 1311, 1315 |
| C3 support matrix | 1312, 1370 |
| P1–P8 | 1320–1327 |
| G1–G8 | 1330–1336 |
| G9–G13 | 1337–1341 |
| B3, B7 checks in `build`; B4, B5 | 1350, 1351, 1353 |
| C4 conformance from npm | 1302, 1355 |
| C5, C9 `--breaking` | 1301, 1352, 1354, 1360, 1361 |
| C6 `readme_title` | 1328 |
| C7, C11, C12, C13 init and lint | 1362, 1363, 1366, 1365 |
| C10 `explode` | 1364 |
| B8 fidelity | 1371 |
| Unsourced shapes | 1310 and each shape task's "Waits on H-12" |
| Decisions H-1 to H-26 | the "Waits on" lines |
| Names | 1372 and the [names page](m18-python-go-gaps-names-to-confirm-v1.md) |

**Consistency.** No "TBD". Every task lists files, tests, a commit and dependencies. Every Stainless claim cites a pin
or an UNCONFIRMED row of the design appendix §B. A ruling against an H-recommendation changes the briefs that wait on
it before dispatch.
