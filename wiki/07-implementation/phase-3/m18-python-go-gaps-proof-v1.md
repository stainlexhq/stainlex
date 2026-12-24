---
title: The M18 Python and Go gaps proof (v1)
version: 1
status: draft 2026-12-24
milestone: M18
---

# The M18 Python and Go gaps proof (v1)

This page lists every task of the [M18 plan](m18-python-go-gaps-plan-v1.md) (every `### Task` heading on its pages,
including [tasks 5](m18-python-go-gaps-plan-tasks-5-v1.md) and [tasks 6](m18-python-go-gaps-plan-tasks-6-v1.md)) with
its issue, the spec file that proves it, the commits that landed it and the date. Commits are short SHAs from
`feat/m18-python-go-gaps` (built from `9afaab2c2`, the M17 tip, on 2026-12-23). Dates are commit dates; a task with
several commits (the build, then its review fixes) lists them in order and shows the last date of the span.

One item is **pending**: task 1373 (the gate, which is the full CI on the PR to develop, ruling R3). Every other
task is merged on the feature branch.

A spec named here ran green in its lane before the merge. Nothing on this page replaces the gate (task 1373). The
names as built are on [names to confirm](m18-python-go-gaps-names-to-confirm-v1.md) §6.

## 1. The 0.1.4 hotfix (1300-1307)

Shipped before the M18 build and released (ruling R1); the build did not redo them. Dates are 2026-12-16.

| Task | Issue | Spec | Commits | Date |
|---|---|---|---|---|
| 1300 | `adopt` reads bounded git output on a mature repository | `git-history.service.spec.ts` | `d6fc742d9`, `a6a41e41f`, `a59145fcd` | 2026-12-16 |
| 1301 | the baseline check reports only errors the base does not have | `baseline-compile-check.base-output.spec.ts` | `5e2df00db`, `c1427de6f` | 2026-12-16 |
| 1302 | Python and Go conformance refuse cleanly from the package | `python.conformance-driver.spec.ts` | `79d7f4001`, `d68abcc67` | 2026-12-16 |
| 1303 | TypeScript imports a page item from another resource | `pagination-page-params.acceptance.spec.ts` | `8201c0f98` | 2026-12-16 |
| 1304 | Go writes `go.sum` so `go build` works out of the box | `go-package-files.service.spec.ts` | `068d35ba0` | 2026-12-16 |
| 1305 | no stray empty `//` line ends a Go doc comment | `go-hostile-names.process.spec.ts` | `315accd82`, `f217aa6d8` | 2026-12-16 |
| 1306 | release: the hotfix shipped in 0.2.0 (ruling R1) | the release workflow (no spec) | release 0.2.0 on `main`: `0769b4907`, `2283ad444`, merged by `97499bbf0` (tag `v0.2.0`) | 2026-12-18 |
| 1307 | `main` is merged back into `develop` after every release | `back-merge-workflow.spec.ts` | `c76fbcb13`, `1793ffe16` | 2026-12-16 |

## 2. Seams (1310-1315)

| Task | Issue | Spec | Commits | Date |
|---|---|---|---|---|
| 1310 | spike: Stainless evidence for the unsourced shapes (reference SDKs v3, 8 pins) | none (evidence page) | `35daea64d` | 2026-12-23 |
| 1311 | user-facing diagnostic messages, detail behind `--debug` | `diagnostic-json.service.spec.ts` | `f6b1ff590`, `e764bbe0b` | 2026-12-23 |
| 1312 | one refusal registry per target, every refusal from a row | `go-refusal-registry.constant.spec.ts` | `4ede5487e`, `dceacc437`, `aa8177157`, `b0489f9df` | 2026-12-23 |
| 1313 | skip-and-warn with `--skip-unsupported` | `integration.skip-unsupported.spec.ts` | `19e704f9f`, `b18ed6cab`, `48ac5669c`, `180e769be`, `82f823d74` | 2026-12-23 |
| 1314 | a blocked target always exits 1 | `build-blocked-target.spec.ts` | `8e45299c2` | 2026-12-23 |
| 1315 | repeated Notes are grouped in every report | `note-group-phrases.constant.spec.ts` | `1e9ed8d61`, `8b4f55df8`, `3355d3c08` | 2026-12-23 |

## 3. Python lane (1320-1328)

| Task | Issue | Spec | Commits | Date |
|---|---|---|---|---|
| 1320 | non-string (integer) path parameters | `python-petstore-shapes.spec.ts` | `e6c064874` | 2026-12-23 |
| 1321 | page pagination with plain fields | `python-request-shapes.spec.ts` | `a75a43303` | 2026-12-23 |
| 1322 | `alias` and `format` on one field | `python-petstore-shapes.spec.ts` | `1b4474507` | 2026-12-23 |
| 1323 | a path or body parameter whose name clashes is renamed | `python-wire-names.spec.ts` | `37ce2f595` | 2026-12-23 |
| 1324 | a request body sent whole (plus the nullable body unwrap) | `whole-body.acceptance.spec.ts` | `ce55bd360`, `31c8839f6`, `db60fcc48`, `ce13800ce`, `d4c24fd6d` | 2026-12-23 |
| 1325 | an object inside a map gets a name | `python-map-object.spec.ts` | `265b23690`, `5bdd61954` | 2026-12-23 |
| 1326 | offset pagination | `python-pagination.process.spec.ts` | `041c9b34d` | 2026-12-23 |
| 1327 | the params twin of a shared model | `python-shared-params.spec.ts` | `5328b2eac`, `4f9a6e1de` | 2026-12-23 |
| 1328 | `readme_title` for Python and Go | `python-readme.spec.ts` | `1a42f7cdb`, `3ff1a1ff3`, `029138243` | 2026-12-23 |

## 4. Go lanes (1330-1341)

| Task | Issue | Spec | Commits | Date |
|---|---|---|---|---|
| 1330 | non-string path parameters | `go-path-parameters.process.spec.ts` | `553d3d357` | 2026-12-23 |
| 1331 | header parameters | `go-header-parameters.process.spec.ts` | `ad9eb7895`, `799802c23` | 2026-12-23 |
| 1332 | a map response | `go-map-response.process.spec.ts` | `d82f69580` | 2026-12-23 |
| 1333 | `$shared` closed over what it uses | `shared-model-closure.service.spec.ts` | `4bc8610b8`, `8137d4a28` | 2026-12-23 |
| 1334 | an array whole body | `go-array-body.process.spec.ts` | `48d65b467` | 2026-12-23 |
| 1335 | a v1 raw body with a query | `go-raw-body-query.process.spec.ts` | `90300ba56` | 2026-12-23 |
| 1336 | offset pagination | `go-offset-pagination.process.spec.ts` | `1da13301a`, `32c00e4f1` | 2026-12-23 |
| 1337 | `enable_v2` in the wrong place is reported | `unhonoured-key-report.service.spec.ts` | `99f0e14e3` | 2026-12-23 |
| 1338 | the v2-only refusals | `go-v2-only-refusals.process.spec.ts` | `ccc26c884` | 2026-12-23 |
| 1339 | deprecation comments and README examples | `go-readme-example.service.spec.ts` | `183da501b`, `52800fc94` | 2026-12-23 |
| 1340 | Go repository files | `go-readme-api-md.spec.ts` | `2676b8f50`, `9ae7ff93a` | 2026-12-23 |
| 1341 | the Go client credentials refusal is traced and named | `go-security-scheme-shape.service.spec.ts` | `a7b905ab6` | 2026-12-23 |

## 5. Checks (1349-1358)

| Task | Issue | Spec | Commits | Date |
|---|---|---|---|---|
| 1349 | Python repository files | `python-organisation-files.spec.ts` | `91fde2799` | 2026-12-23 |
| 1350 | Python checks in `build` | `python-check-environment.service.spec.ts` | `01c78602c`, `652bcea72`, `debff894e`, `4e96cf978`, `af1f21c4d`, `cd163d382`, `1d032bc36`, `cf228cbb9` | 2026-12-23 |
| 1351 | Go checks in `build` | `target-check.go.process.spec.ts` | `2c3da1bbf`, `e4a789715` | 2026-12-23 |
| 1352 | `--breaking` uses the pinned type-checker | `integrated-tree-check.pyright.spec.ts` | `cd973c89b`, `aad295ad7` | 2026-12-23 |
| 1353 | the Python dev lock | `python-dev-lock.spec.ts` | `d256d6471`, `402d8232b` | 2026-12-23 |
| 1354 | `--breaking` checks its prerequisites | `baseline-compile-check.environment.spec.ts` | `9ccf5081c` | 2026-12-23 |
| 1355 | conformance from the npm package | `python-conformance-environment.spec.ts` | `515ffb799`, `877e22387`, `b6adc1b3d`, `6611109e0`, `d6bebbcd4`, `5fb2ec226`, `cd35a754a`, `ec7629c9f` | 2026-12-23 |
| 1356 | `diff --offline` | `diff-command.service.spec.ts` | `a288693ec` | 2026-12-23 |
| 1357 | the parity runner type-checks Python with the pinned pyright | `parity-runner.python.spec.ts` | `b45f16528` | 2026-12-23 |
| 1358 | check environment lock hardening (added in the build; no plan heading) | `check-environment-lock.function.spec.ts` | `cf696e9e6`, `d42a5c5d0`, `8c94b09a5`, `01e94d734`, `c84bfdffc` | 2026-12-23 |

## 6. Breaking policy, init and lint (1360-1368)

| Task | Issue | Spec | Commits | Date |
|---|---|---|---|---|
| 1360 | one position-aware breaking policy | `position-policy.spec.ts` | `bb476ddbb`, `714541d7e` | 2026-12-23 |
| 1361 | breaking messages name the change | `surface-change-text.spec.ts` | `758a2341a` | 2026-12-23 |
| 1362 | `init --target` | `init-command.service.spec.ts` | `02bda03c6` | 2026-12-23 |
| 1363 | `init` resolves a relative server URL | `init-yaml-emitter.service.spec.ts` | `9dba045c6` | 2026-12-23 |
| 1364 | per-parameter `explode` | `parameter-serialisation.service.spec.ts` | `74aa262c8`, `7af2eba59` | 2026-12-23 |
| 1365 | `lint --fix` reports what it changed | `lint-fix-report.spec.ts` | `5751bdaa8`, `958f71ce1` | 2026-12-23 |
| 1366 | `init` names and `$shared` closure | `init.acceptance.spec.ts` | `e892bd9aa` | 2026-12-23 |
| 1367 | a skipped method that a README example calls | `skipped-readme-example.service.spec.ts` | `448b48d98` | 2026-12-23 |

## 7. Close (1370-1373)

| Task | Issue | Spec | Commits | Date |
|---|---|---|---|---|
| 1370 | the support matrix | `generate-support-matrix.spec.ts` | `ba4751446`, `64b93c222`, `0d222e1dc`, `2bf182ae7` | 2026-12-24 |
| 1371 | the fidelity report | `measure-fidelity.spec.ts` | `08f7a8d88` | 2026-12-23 |
| 1372 | names, F-pages and proof | `tools/verify-wiki.py` | `12c8cfe59` (proof page and names), then the final records pass on lane `m18/1372-records` (F-page notes, fidelity numbers, one source for the repository slug) | 2026-12-24 |
| 1373 | the gate | the three acceptance specs and the full CI | pending (the full CI on the PR to develop) | pending |

## 8. Tasks added during the build

| Task | Issue | Spec | Commits | Date |
|---|---|---|---|---|
| 1368 | one field order for every target (no plan heading) | `schema-property-order.constant.spec.ts` | `166a8653c`, `6b57fe1fa` | 2026-12-24 |
| 1374 | honour `organization.github_org` for Python and Go | `integration.github-org.spec.ts` | `be9cfaf8b`, `cf431d1a7` | 2026-12-24 |
| 1375 | `openapi.code_samples` does not change SDK output | `extension-scan.service.spec.ts` | `0be6881fa` | 2026-12-23 |
| 1376 | a `targets.<t>` key is owned by target `<t>` at any depth | `unhonoured-key-report.service.spec.ts` | `ebfaf82de`, `0533ad406` | 2026-12-24 |
| 1377 | Python repository links from the resolved production repo | `python-repository-links.spec.ts` | `c9e29a0d6`, `6856824ca`, `54ef93fa8` | 2026-12-24 |

## 9. Pagination completeness (1378-1399)

| Task | Issue | Spec | Commits | Date |
|---|---|---|---|---|
| 1378 | Go page fields with no purpose | `go-page-forms.process.spec.ts` | `ea5d59dd9`, `f07681544` | 2026-12-24 |
| 1379 | Go paged POST | `go-paged-post.process.spec.ts` | `ebb24ac89`, `a6fb3e997` | 2026-12-24 |
| 1381 | one conformance fixture per kind and option | `scenario-pagination-fixtures.spec.ts` | `c3e08472a` | 2026-12-23 |
| 1382 | Python page writer split per kind | `python-pagination.process.spec.ts` (refactor, existing specs) | `50f5513d8` | 2026-12-23 |
| 1383 | Python `cursor_url` | `python-pagination.process.spec.ts` | `68eacc671` | 2026-12-23 |
| 1384 | Python `page_number` without its page fields | `pagination-file.service.spec.ts` | `8eee76718` | 2026-12-23 |
| 1385 | Python `offset` without a total, with a start field | `pagination-file-pins.spec.ts` | `96fd16f09` | 2026-12-23 |
| 1386 | Python top-level-array responses and header fields | `pagination-file-pins.spec.ts` | `7550e8fc9` | 2026-12-23 |
| 1387 | Python nested fields | `pagination-file-nested.spec.ts` | `eb0a551ee`, `9a9ffbd41`, `552094328` | 2026-12-24 |
| 1388 | Python `continue_on_empty_items`, `description`, `max_per_page`, body cursors | `pagination-file-options.spec.ts` | `c0d8fbacf` | 2026-12-24 |
| 1389 | Go page resolution for both surfaces, per kind | `pagination-file.service.spec.ts` (refactor, existing specs) | `5730d5e25` | 2026-12-23 |
| 1390 | Go `cursor` | `pagination-fixture.spec.ts` | `169e64d7c` | 2026-12-23 |
| 1391 | Go `cursor_id` on v2, backward schemes on both | `pagination-fixture.spec.ts` | `c37aab555` | 2026-12-23 |
| 1392 | Go `cursor_url` | `pagination-fixture.spec.ts` | `a0485f953` | 2026-12-23 |
| 1393 | Go `page_number` | `pagination-fixture.spec.ts` | `2ce266c5e` | 2026-12-23 |
| 1394 | Go `fake_page` | `pagination-fixture.spec.ts` | `bffffaf88` | 2026-12-23 |
| 1395 | Go `offset` without a total, with a start field | `go-offset-pagination.process.spec.ts` | `b9a0e5537` | 2026-12-23 |
| 1396 | Go top-level-array responses and header fields | `go-offset-pagination.process.spec.ts` | `072acad74` | 2026-12-23 |
| 1397 | Go nested fields (and the Link-header parse) | `go-link-header.process.spec.ts` | `47873c4da`, `551c650f4`, `580302d3a`, `e4d88b34d`, `3022739ad` | 2026-12-24 |
| 1398 | Go body cursors and `continue_on_empty_items` | `pagination-fixture.spec.ts` | `ded223892`, `248daea5f` | 2026-12-24 |
| 1399 | pagination close (status tables, U-38 to U-49) | none (wiki, `verify-wiki`) | `75071cf73` | 2026-12-24 |

## 10. Honcho in Go and the gate blockers (1420-1435)

| Task | Issue | Spec | Commits | Date |
|---|---|---|---|---|
| 1420 | Go query fields beside a JSON body | `go-query-beside-body.process.spec.ts` | `35ceb507b`, `29d9b7734` | 2026-12-24 |
| 1421 | Go unknown values | `go-unknown-value.process.spec.ts` | `2ed4bb9b4`, `37d09ba50` | 2026-12-24 |
| 1422 | Go v2 nullable maps, lists and formatted query primitives in params | `go-nullable-params.process.spec.ts` | `5b6cda131` | 2026-12-24 |
| 1423 | Go nullable inline objects and maps in responses | `go-nullable-response-object.process.spec.ts` | `4d2233a60`, `f0bbea8fd`, `c096de6f5` | 2026-12-24 |
| 1424 | Go v2 path fields beside query fields, alone on a GET, beside multipart | `go-path-field-scopes.process.spec.ts` | `ab1b04f07` | 2026-12-24 |
| 1425 | Go bodies sent whole with no `body_param_name` | `go-unnamed-whole-body.process.spec.ts` | `cd6e4008c` | 2026-12-24 |
| 1426 | Honcho Go acceptance | `m18-honcho-go-acceptance.e2e.spec.ts` | `075f4ac98`, `b29036fc6` | 2026-12-24 |
| 1430 | Python optional security matches the pin | `python-optional-security.spec.ts` | `749787825`, `d64ea6c69`, `28729dbbd` | 2026-12-24 |
| 1431 | Go v1 shared models used in requests | `go-v1-shared-params.process.spec.ts` | `cd4598403`, `09c2a207a` | 2026-12-24 |
| 1432 | Python plain header parameters | `python-client-sent-headers.spec.ts` | `1405b31c2`, `28729dbbd` | 2026-12-24 |
| 1433 | Python raw binary body beside query parameters | `python-petstore-v3.process.spec.ts` | `9eb143dea`, `28729dbbd` | 2026-12-24 |
| 1434 | Go page item from an undeclared `allOf` object | `go-page-item-object.process.spec.ts` | `58c3f6105`, `09c2a207a` | 2026-12-24 |
| 1435 | Python positional array body sent whole | `python-petstore-v3-shapes.spec.ts` | `b7d2c82c9`, `28729dbbd` | 2026-12-24 |

Also built and merged without a plan heading: task 1329 (Python model field order as Stainless sorts it, `9c2f0475d`,
`eaff49a6a`), task 1342 (a Go v2 response that is a list of inline objects, `341b169c4`, `e10d4c469`) and task 1380
(the pagination evidence spike, `42b502979`, `ae2e06059`; evidence only). The layering fix (ruling R56, F37) is
`f50992777`, merged as `aa92583a1`: the SDK model carries the resolved repository and its slug, and no target imports
`@stainlex/config`.

## 11. The UNCONFIRMED register, U-28 to U-53

The M18 build added U-28 to U-53 to the register in [design appendix §B](m18-python-go-gaps-design-appendix-v1.md);
U-1 to U-27 were there at the design. Each row names the form, the pin it was composed from and the task. In short:

1. U-28 to U-37: Go pagination forms with no pin (the `Link` header parse, the v1 `cursor_url` and `page_number`
   pages, the v2 `offset` start field, integer header fields, body cursors, paged POSTs). Tasks 1390 to 1398, 1379.
2. U-38 to U-44: Go query, path and whole-body compositions (query fields beside a JSON body, a path field beside
   query or multipart fields, a path field alone on a GET, an unnamed list or map body, a v1 map of params). Tasks
   1420, 1424, 1425.
3. U-45 to U-49: the Go v2 generic page holder, `has_next_page` on `cursor_url` and `page_number` pages, Python
   `offset` with a start field and no total, aliased Python page fields, `continue_on_empty_items` with
   `has_next_page`. Tasks 1385, 1387 to 1389, 1392, 1393.
4. U-50: a Go page item from an `allOf` object no model declares (task 1434). U-51 (Python scalar header
   parameters, task 1432), U-52 (a Python raw binary body beside query parameters, task 1433) and U-53 (the Python
   positional array body sent whole, task 1435) are in the register since the Python lane merged.

The three Python tasks 1430, 1432 and 1433 follow the evidence rule; where a pin does not show a form, the generator
writes it by analogy and marks it UNCONFIRMED (D151).

## 12. The overnight rulings

On the night of 2026-12-23 the maintainer delegated decisions ("choose the best, scalable, minimal-code and robust
approach"). Twenty-three decisions were taken and logged in the ledger folder's `overnight-decisions-2026-12-23.md`
(gitignored, so summarised here, not linked). Each has the question, the options, the choice and the cost if wrong.
The standing rules were: follow a pinned Stainless SDK where one shows the form, otherwise the nearest pinned analogy
marked UNCONFIRMED; one shared mechanism over per-target copies; no new flags or keys unless a gate needs them; never
change default output or exit codes without a log line; never push or merge `main`.

| # | Decision in one line |
|---|---|
| 1 | Fix all five minor findings of conformance-from-npm (task 1355). |
| 2 | Add tasks 1374 (`github_org`) and 1375 (`code_samples` is a Note for every target) so Honcho builds. |
| 3 | Accept the Python page writer names and the `paginationPageInBody` refusal row (tasks 1382 to 1386). |
| 4, 5 | Shared field order: `id` then `token` lead; params sort within their location with headers last (task 1368, rulings R31, R32). |
| 6 | Go body cursors: the runtime `Clone` copies the body, the generated lines stay as pinned (R33). |
| 7 | Go `Link` header parse equals TypeScript's, RFC 8288 correct (R34, U-28). |
| 8 | A key under `targets.<t>` belongs to `<t>` at any depth (1376); Python repo links (1377); Honcho Go analysed before tasks. |
| 9 | One resolved production repository in `@stainlex/config` used by every reader (R36). |
| 10 | Honcho Go gate input sets `enable_v2: true`; tasks 1378, 1379, 1420 to 1426 (R37). |
| 11 | Python page holders checked against `pagination.py` names; `has_next_page` stops before empty-items (R39). |
| 12 | One pair of page-class name mappings on `PythonNamingService` (R40). |
| 13 | `--target` narrows which targets count as generated for key verdicts (R41). |
| 14 | Disk full: the Go build cache is cleared and the hourly sweep clears it under 20 GB (R42). |
| 15 | Body cursors only on POST, PUT and PATCH; TypeScript `Link` parse fixed too; nil `Clone` is a typed error (R43). |
| 16 | `--target` also narrows spec-extension verdicts; an unfiled bare `production_repo` writes no repository (R44). |
| 17 | One strict repository rule, GitHub's owner and name characters, for every reader (R45). |
| 18, 19 | Evidence must be Stainless-bannered: re-pin openai-go v2.7.1 and metronome-go for 1420, 1421, 1379 (R46, R47). |
| 20 | The Go nullable inline object tag form is UNCONFIRMED (R48). |
| 21 | Nullable lists and maps only in JSON bodies; the query form stays refused (R49). |
| 22 | Tasks 1430 to 1434 for the gate blockers; Petstore `$shared` stays closed by `lint --fix` (R50 to R52). |
| 23 | Task 1435, a positional array body as a keyword argument, UNCONFIRMED; optional security only from the pinned root case (R54, R55). |
| 24 | The SDK model carries the resolved repository and slug; no target imports config (R56); the support matrix shows no internal owner ids (R57). |

Rulings R46 to R57 in short, as the ledger records them:

1. **Admissible pins (R46, R47, R48).** Evidence must be Stainless-bannered (D103): openai-go `e75e3aaf` is Castiron
   output, so the Go lanes re-pin openai-go `a157b3db` v2.7.1 and, for the paged POST, metronome-go `92cc7230`. The Go
   nullable inline object tag form has no pin and is UNCONFIRMED.
2. **Nullable lists and maps (R49).** Only in JSON bodies; the query form stays refused.
3. **Gate blockers (R50 to R52, R54).** The pre-check found five blockers (tasks 1430 to 1434) and the Python
   build found a sixth (1435). The gate seeds the Python check environment online first (R52); the positional array
   body is written as a keyword argument by analogy and marked UNCONFIRMED (R54).
4. **Petstore `$shared` via `lint --fix` (R50).** Petstore keeps `$shared` closed by running `lint --fix` on a copy
   before the build; the generator is not changed to close it on its own.
5. **Optional security (R51, R55).** It matches the Honcho pin: only a root-level empty alternative makes the key
   optional; a per-operation `{}` keeps `_validate_headers`.
6. **Layering (R56).** The SDK model carries the resolved repository and slug; targets read it and import only the
   SDK model and the writer kit, never `@stainlex/config`. R53 renamed `orderV1ParamsFields` to
   `orderParamsFieldsHeadersLast`.
7. **Matrix wording (R57).** The generated support matrix speaks to users: no internal owner ids (D149); the
   generator maps each to user-facing text.
