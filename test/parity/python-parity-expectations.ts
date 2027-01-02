import { ParityCheckStatus } from '@stainlex/migrate';

import type { IParityExpectation } from './interfaces/i-parity-expectation.js';
import { isaacusReason, phase3Owner } from './parity-run-support.js';

/** Why honcho's check 2 rows stay: the owner accepted the optional arguments among them (D277). */
const honchoSurfaceReason =
  "Check 2's rows are measured and decide nothing (D276). 16 of the 17 are added optional arguments of a newer runtime, accepted by the owner's decision D277 (2027-01-02); the 17th is the added export `types.MessageSearchOptions`.";

/**
 * Check 1 failed at its compile step (pyright reports errors in the baseline's tests), check 2
 * failed, and check 3 did not run: the compile failed, or, for a tier C row, the matrix runs none.
 */
const compileFailedStatuses: readonly ParityCheckStatus[] = [
  ParityCheckStatus.failed,
  ParityCheckStatus.failed,
  ParityCheckStatus.notRun,
];

/**
 * The Python parity proof's verdicts (task 634, 2026-11-28; fix round 1, task 636, round 2, task
 * 637, round 3, task 638, 2026-12-05, and follow-up 481-T, 2026-12-06), one per checked Python
 * row of the fixture matrix, in its order. A refusing code or a failing check is a
 * fix row for the M7 fix rounds (tasks 636–639); a round, or a seeded tool, that changes a verdict
 * updates its entry here. The per-code messages are in
 * `test/parity/results/python/<fixture>/build-refusal.json`, the differences in its
 * `parity-result.json`. Check 1 runs the seeded npm pyright (`pnpm seed:pyright`); an unseeded one
 * fails the run with that command named, matching no verdict.
 */
export const pythonParityExpectations: readonly IParityExpectation[] = [
  {
    fixtureId: 'anthropic-sdk-python-0.90.0',
    refusingCodes: [],
    checkStatuses: compileFailedStatuses,
    // Task 637: check 1 60 → 57, the three `tests/conftest.py` rows of the unresolved
    // `inline_snapshot` import, which the seeded wheelhouse now holds (D106); check 2 1103 → 1100,
    // the package root's `NoneType` and `APIResponse`/`AsyncAPIResponse` rows. Task 638 (a tier B
    // measurement): check 2 1100 → 1102. Nine `*Error#request_id was removed` rows join, as A reads
    // its own `request-id` (ruling 2); seven go: `RequestOptions#security`, the four
    // `batches.create` signatures (`Request`), `CitationsDelta#citation` and `ToolParam#input_schema`
    // (now A's `InputSchema`). Task 638 (Go round 3): check 1 57 → 48. The compile step now repeats
    // against the baseline SDK itself, so `tests/conftest.py`, whose nine errors the baseline has
    // too, is `failingOnBaseline`.
    differenceCounts: [48, 1102, 0],
    owner: null,
    ownerReason: null,
    ownersByCheck: [],
  },
  {
    fixtureId: 'isaacus-python-12b6674c',
    // 4 → 2 (task 1374, measured 2026-12-23): `targets.python.readme_title` is honoured (1a42f7cdb, F34)
    // and so is `organization.github_org` (F37); left: `openapi.code_samples` (F36) and
    // `readme.example_requests.nested_params.response_property` (F34). 2 → 1 (task 1375):
    // `openapi.code_samples` is a Note, as it changes the published spec, not the SDK (F36, F2).
    // 1 → 0 (F46 T4, measured 2027-01-01): `response_property` is honoured (F34), so the build writes the SDK.
    // First measurement, 2027-01-01: check 1 passes; check 2's two rows are the optional `options` argument
    // of `Stream` and `AsyncStream`; check 3's one row is that the baseline's tests send no request.
    refusingCodes: [],
    checkStatuses: [ParityCheckStatus.passed, ParityCheckStatus.failed, ParityCheckStatus.failed],
    differenceCounts: [0, 2, 1],
    owner: phase3Owner,
    ownerReason: isaacusReason,
    ownersByCheck: [],
  },
  {
    fixtureId: 'onebusaway-python-1.31.0',
    refusingCodes: [],
    // Follow-up 481-T (2026-12-06): checks 1 and 2 pass; check 3 is not run (tier C).
    checkStatuses: [ParityCheckStatus.passed, ParityCheckStatus.passed, ParityCheckStatus.notRun],
    // Task 637: check 2 55 → 52, the package root's three rows. Task 638: check 2 52 → 36, the nine
    // `*Error#request_id` rows, `RequestOptions#security` and the six `types.References` rows
    // (`Agency`, not `ReferencesAgency`); none joins. Follow-up 481-T (2026-12-06): check 1 4 → 0 and
    // check 2 36 → 0, every row the plural `IDs` of `route_ids_for_agency` and `stop_ids_for_agency`
    // (the four compile rows of `RouteIDs…`/`StopIDs…ListResponse`, 28 rows of the two response
    // types, 8 client property and method rows); none joins (F22 surface notes, 481-T).
    differenceCounts: [0, 0, 0],
    owner: null,
    ownerReason: null,
    ownersByCheck: [],
  },
  {
    fixtureId: 'honcho-python-core-9be4f056',
    refusingCodes: [
      // 3 → 2 since `readme_title` is honoured for Python (1a42f7cdb, F34); 2 → 1 since
      // `organization.github_org` is (task 1374, F37); 1 → 0 since `openapi.code_samples` is a Note
      // (task 1375, F36, F2): the build writes the SDK (measured 2026-12-23).
      // Task 636: 29 → 10. Its 23 keyword path parameters are written now (beside sent ones as
      // H writes them, fix round 1); the methods they hid show 3 more bodies sent whole and 2 with
      // query and body parameters together. Task py-writer-gaps (2026-12-06): 10 → 10. Query and
      // body together is written now, and those two methods (peers.sessions.list,
      // sessions.messages.list) refuse instead as a body sent whole (8 such rows in all).
      // Task 1321: 10 → 9. The `page` scheme's `total` and `size` have no purpose and are plain
      // page fields now (H pagination.py:13-37@9be4f05), so the scheme is written, not refused.
      // Task 1324: 9 → 6. The map and array bodies sent whole of sessions.peers.add, set and remove
      // are written (H resources/workspaces/sessions/peers.py:112-238@9be4f05); the five left are
      // nullable model bodies, which H spreads into their fields, and DeriverStatus. Merged with task
      // 1325 (DeriverStatus written): 6 → 5, the five nullable model bodies. Task 1324 follow-up:
      // 5 → 0. The SDK model reads a nullable model body as the model, so its fields are spread as H
      // spreads them (H resources/workspaces/workspaces.py:135-183@9be4f05).
    ],
    // Task 1375 (2026-12-23): the first written run. Check 1 2 rows, check 2 91, check 3 40; task 1377
    // (2026-12-24) re-measured them unchanged: the repository links are files the checks do not compare.
    // Task 1373 (2026-12-24) re-measured after task 1430 (optional security sets the test key and
    // writes no header validation): check 1 2 → 0 and passes; checks 2 and 3 are unchanged at 91 and 40.
    // 2026-12-30: check 3 40 → 30. The nullable date-time query parameter `expires_at` of `POST /v2/keys` is sent as
    // H sends it, `2019-12-27T18:11:19.117000+00:00`; it had a space for the `T`. Five requests, each two rows.
    // 2027-01-01: check 3 30 → 0 and passes. An upload no longer sends its path parameter as a form field
    // too (F15, F46 T1): fifteen requests, each two rows. Check 2 91 → 17, measured 2027-01-01: the surface
    // reader follows annotated resources (F41, F46 T5). The 17 left are 10 of the client's and the streams'
    // optional arguments (`content`, `files`, `options`), 6 of `model_dump` and `model_dump_json`, and the added
    // export `types.MessageSearchOptions`.
    checkStatuses: [ParityCheckStatus.passed, ParityCheckStatus.failed, ParityCheckStatus.passed],
    differenceCounts: [0, 17, 0],
    owner: phase3Owner,
    ownerReason: honchoSurfaceReason,
    ownersByCheck: [],
  },
  {
    fixtureId: 'lumaai-python-6360134a',
    refusingCodes: [],
    // Task 637: check 1's compile step judges only the baseline's tests (output parity §7, round 2),
    // so the head's own `noxfile.py` and SDK files no longer fail it; the suite runs and check 3 passes.
    checkStatuses: [ParityCheckStatus.passed, ParityCheckStatus.failed, ParityCheckStatus.passed],
    // Check 2 39 → 36, the package root's three rows (task 637). Task 638: 36 → 10, the 16 nested
    // class name rows, the nine `*Error#request_id` rows and `RequestOptions#security`; none joins.
    // The 10 left are the older runtime vintage (client `content`, `Stream` `options`), accepted as
    // a measured runtime-version difference for F22 acceptance 3 by D109 (user, 2026-12-06).
    differenceCounts: [0, 10, 0],
    owner: phase3Owner,
    ownerReason:
      "D109 (user, 2026-12-06): check 2's 10 rows are a measured runtime-version difference, additive optional keyword arguments (client post/put/patch/delete `content`, Stream `options`) that the pinned anthropic-sdk-python changelog dates to 0.76.0 (2026-01-13) and 0.84.0 (2026-02-25), after lumaai 1.18.2 (2025-12-19); F22 acceptance 3 closes on lumaai, with a phase 3 re-check.",
    ownersByCheck: [],
  },
];
