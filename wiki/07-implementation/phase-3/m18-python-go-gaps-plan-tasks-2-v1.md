---
title: M18 Python and Go gaps plan, tasks 2 (v1) — the seams (1310–1315) and the Python lane (1320–1328)
version: 1
status: draft 2026-12-15, awaiting the maintainer's decisions H-1 to H-26 (design §0)
milestone: M18
---

# M18 Python and Go gaps plan, tasks 2

The seams (1310–1315) and the Python lane (1320–1328) of the [M18 plan](m18-python-go-gaps-plan-v1.md), whose global
constraints and review focus apply. Context: [design](m18-python-go-gaps-design-v1.md) §1.3 and §4–§6;
[design 2](m18-python-go-gaps-design-2-v1.md) §7. Each brief is written for the recommended option of the H-rows it
waits on. Python paths are under `packages/targets/python/src` unless stated.

---

## Seams (1310–1315)

### Task 1310: spike, Stainless evidence for the unsourced shapes (M)
- **Question.** Which published Stainless-generated Python or Go SDKs show the rows the appendix §B marks U-1 to U-9
  and U-16 (a non-string path parameter, an offset page, `alias` with `format`, a parameter-name clash, `shared_params`,
  an array whole body, a top-level map response, a v1 raw body with a query, `requirements-dev.lock`)?
- **Do.** Only if H-12 is approved: search public GitHub for Stainless-bannered SDKs (D103 item 2), pin each hit by
  commit SHA through `pnpm reference:fetch` (D97), read-only; record each in
  [reference SDKs v2](../../03-stainless-reference/reference-sdks-v2.md)'s successor page with file:line per row.
  Time box: 2 hours. Without approval: record "not run" and stop.
- **Pass.** Each row cited or kept UNCONFIRMED with the search made. **Fallback.** The shape tasks write by analogy
  and keep the UNCONFIRMED marks.
- **Files.** `test/reference/<pin>/reference.json` per pin; `wiki/03-stainless-reference/reference-sdks-v3.md`
  (create; v2 unchanged) and its index row. **Commit:** `docs(wiki): reference SDKs v3, evidence for the M18 shapes`.
- **Depends on:** H-12. **Produces:** the evidence lines of 1320–1336 and 1353.

### Task 1311: user-facing diagnostic messages (M)
- **Files.** `packages/diagnostics/src/interfaces/i-diagnostic.ts` (optional `detail`);
  `packages/core/src/services/target-finding-mapper.service.ts` (the design §5.2 message; owner and reason into
  `detail`); `packages/config/src/services/unhonoured-key-report.service.ts` (owner and phase into `detail`);
  `packages/migrate/src/services/migration-report.service.ts`, `constants/migration-renames.constant.ts` (public docs
  links); `apps/cli` reporter (`detail` under `--debug`; always in JSON); `docs/cli/global-flags.md`,
  `output-formats.md`.
- **Tests.** `it('keeps owners and evidence out of the message')`; `it('prints the detail with --debug')`;
  `it('writes detail in --format json')`; the reporter snapshots updated.
- **Commit:** `feat(diagnostics): messages for users, detail behind --debug (F4)`. **Depends on:** 1306 merged back.
  **Waits on:** H-9.

### Task 1312: a refusal registry per target (L)
- **Files.** `packages/writer-kit/src/interfaces/i-unwritable-shape-row.ts` (kind, user phrase, internal reason,
  owner, evidence status); Python `constants/unwritable-shape-rules.constant.ts` and the Go `*-refusal` and `*-scope`
  constants rebuilt as row tables, each refusal made from a row; TypeScript's `unwritable-shape-owners.constant.ts`
  extended to rows; split files to stay under the line caps.
- **Behaviour.** No message, code or refusal set changes except the wording of 1311.
- **Tests.** `it('builds every refusal from a registry row')` per target; every refusal spec unchanged in substance;
  the parity refusal lists (`go-parity-refusals.ts`, `python-parity-expectations.ts`) unchanged.
- **Commit:** `refactor(targets): every refusal comes from a registry row`. **Depends on:** 1311.
  **Produces:** the rows the shape lanes lift and 1370 renders.

### Task 1313: skip-and-warn (L)
- **Files.** `packages/core/src/services/target-build.service.ts` (`--skip-unsupported`: synthesise exclusions before
  `toWrittenModel`, re-inspect to a fixed point; a client-level shape still blocks); a mapper from shape location to
  member (method, model, scheme); the `skip` patch on each `NotYetWritten` (design §4.2); `lint-fix.service.ts`
  applies it; `Unsupported/Skipped` on F4 and the catalogue; the summary line and JSON `skipped`; `apps/cli` the flag;
  `docs/cli/commands/build.md`, `exit-codes.md`.
- **Tests.** `it('raises one Unsupported/Skipped per skipped member')`; `it('skips the methods that use a skipped
  model')`; `it('still blocks on a client-level shape')`; `it('exits 0 with skips and 1 with --fail-on warning')`;
  `it('adds skip: [python] with lint --fix')`; Petstore v3 builds Python and Go with the flag on 0.1.3's writers.
- **Commit:** `feat(build): skip unwritable members with a warning (F20)`. **Depends on:** 1312.
  **Waits on:** H-5, H-6, H-7, H-8.

### Task 1314: one exit code for a blocked target (S)
- **Do.** Reproduce SG `08` (exit 2) and `09` (exit 1) with their configs; trace the path to 2; map a blocked target
  to 1 (`exit-code.service.ts:21-26`). Record the cause on F42 (appendix §B U-13).
- **Tests.** `it('exits 1 for a target blocked by an unwritable shape')` for both invocations.
- **Commit:** `fix(cli): a blocked target always exits 1`. **Depends on:** 1313.

### Task 1315: group repeated Notes (S)
- **Files.** `apps/cli/src/services/diagnostics-reporter.service.ts` (one line per Note code with a count; the list
  under `--verbose`; JSON unchanged).
- **Tests.** `it('prints 85 NotConfigured notes as one line')`; `it('lists them with --verbose')`.
- **Commit:** `feat(cli): group repeated notes`. **Depends on:** 1311. **Waits on:** H-10.

---

## Python lane (1320–1328)

Each task lifts its registry row (1312), writes the shape, and adds a golden, a conformance case and, where a pin
shows the shape, a parity expectation. Each names the design 2 section it implements.

### Task 1320: non-string path parameters (S)
- **Files.** `constants/unwritable-shape-rules.constant.ts` (`:377-385`, `:420-422` admit `int`, `float`, `bool`);
  `services/resource-method.service.ts` (the empty-value guard for `str` only). Design 2 §7.1.
- **Tests.** Petstore `pets.retrieve` golden; conformance `0` → `/pet/0`; the refusal spec updated.
- **Commit:** `feat(python): integer path parameters (F22)`. **Depends on:** 1312, 1310. **Waits on:** H-12, H-14.

### Task 1321: page pagination with plain fields (S)
- **Files.** `services/pagination-scheme.service.ts` (`findPropertyProblem` accepts a purpose-less response field).
  Design 2 §7.4.
- **Tests.** A golden equal to H `pagination.py:13-37`; the Honcho parity row.
- **Commit:** `feat(python): page fields without a pagination purpose (F22, F13)`. **Depends on:** 1312.

### Task 1322: an alias on a formatted value (S)
- **Files.** `services/python-annotation.service.ts` (format returned apart); `services/python-class.service.ts`
  (one `PropertyInfo(alias=…, format=…)`). Design 2 §7.6.
- **Tests.** Petstore `store.orders.create` golden; conformance wire key `shipDate` with an ISO string.
- **Commit:** `feat(python): alias and format on one field (F22)`. **Depends on:** 1312, 1310. **Waits on:** H-12.

### Task 1323: a parameter-name clash (S)
- **Files.** `constants/unwritable-shape-rules.constant.ts` (`isNameTaken` no longer refuses);
  `services/resource-method-parts.service.ts` (`path_<name>`). Design 2 §7.7.
- **Tests.** `users.update` golden; conformance path and body asserted; `python-wire-names.spec.ts` updated.
- **Commit:** `feat(python): rename a path parameter that clashes with a body field (F22)`. **Depends on:** 1312,
  1310. **Waits on:** H-12, H-15.

### Task 1324: a body sent whole (M)
- **Files.** `services/params-file.service.ts` (`:234`; a params `TypedDict` with `body: Required[...]`); the resource
  method writer (keyword-only `body`; the transform target per design 2 §7.2).
- **Tests.** Goldens equal to H `resources/workspaces/sessions/peers.py:112-238` and `peer_add_params.py`; Honcho
  parity refusal count drops; an array-body conformance case.
- **Commit:** `feat(python): request bodies sent whole (F22, F19)`. **Depends on:** 1312.

### Task 1325: an object inside a map (M)
- **Files.** `packages/sdk-model/src/services/nested-type-naming.service.ts` (recurse into `additionalProperties`
  with the property's name); Python annotation and class services. Design 2 §7.5.
- **Tests.** A golden equal to H `types/deriver_status.py`; the TypeScript golden diff reviewed and recorded (U-19);
  Go goldens unchanged or updated with review.
- **Commit:** `feat(sdk-model): name an object inside a map (F7)`. **Depends on:** 1312. **Waits on:** H-16.

### Task 1326: offset pagination (M)
- **Files.** `services/pagination-scheme.service.ts` (`writtenKinds.offset`); the pagination file service
  (`next_page_info` per F13's offset rules); [F13](../../02-spec/f13-pagination.md) and
  [F22](../../02-spec/f22-python.md) dated notes with the evidence status. Design 2 §7.3.
- **Tests.** A `pagination-file.service.spec` golden; a conformance walk (three pages, stop on total, stop on empty);
  the Spotify fixture builds Python.
- **Commit:** `feat(python): offset pagination (F22, F13)`. **Depends on:** 1312, 1310. **Waits on:** H-12.

### Task 1327: the params twin of a shared model (M)
- **Files.** `services/python-layout.service.ts` (`toParamTwinModulePath` → `types/shared_params/<module>.py`); the
  params import writer; the `shared_params/__init__.py` re-exports. Design 2 §7.8.
- **Tests.** A fixture with a `$shared` model in a request; a golden against the P lead or 1310's pin.
- **Commit:** `feat(python): params twins of shared models (F22)`. **Depends on:** 1312, 1310. **Waits on:** H-12.

### Task 1328: `readme_title` for Python and Go (S)
- **Files.** `packages/config/src/constants/honoured-keys.constant.ts` (`targets.python.readme_title`,
  `targets.go.readme_title`); `packages/sdk-model/src/services/readme-model.service.ts` (per-target title);
  `packages/artefacts/src/services/python-readme-intro-section.service.ts` and the Go intro section;
  [key mapping](../../04-migration/key-mapping-targets.md) rows. Design 3 §11.3.
- **Tests.** A golden equal to H `README.md:1-8`; `migrate` reports the key honoured.
- **Commit:** `feat(artefacts): readme_title for Python and Go (F34)`. **Depends on:** 1312.
