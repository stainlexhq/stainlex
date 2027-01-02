import { ParityCheckKind, ParityCheckStatus } from '@stainlex/migrate';

import type { IParityExpectation } from './interfaces/i-parity-expectation.js';
import {
  anthropicTypescriptReownedReason,
  isaacusReason,
  phase3Owner,
  phase3Reason,
  wireReownedReason,
} from './parity-run-support.js';

/** Check 1 failed at its compile step, check 2 failed, check 3 not run because the compile failed. */
const compileFailedStatuses: readonly ParityCheckStatus[] = [
  ParityCheckStatus.failed,
  ParityCheckStatus.failed,
  ParityCheckStatus.notRun,
];

/**
 * The TS parity proof's verdicts (task 633, 2026-11-28; re-recorded with the TypeScript suite route,
 * 2026-12-05), one per TypeScript row of the fixture matrix, in its order. Each failing check is a fix
 * row for the M7 fix rounds (tasks 636–639); a round that changes a verdict updates its entry here.
 * The per-difference detail is in `test/parity/results/typescript/<fixture>/`.
 *
 * @remarks
 * Check 1's compile step now resolves the baseline's own test toolchain, installed offline from its
 * pinned lockfile, and the new SDK carries the baseline's `src/lib`, `src/helpers` and `src/_vendor`
 * (633's carried rulings). That cleared hypeman's H2 and H3, and anthropic's `zod` and
 * `deep-object-diff` imports and all of A1 but `src/tools/memory/node`; anthropic's `nock` (not
 * seeded) and `@modelcontextprotocol/sdk/types.js` (not resolved under the SDK's `node` module
 * resolution) remain. Both still fail their compile step, so the jest suite does not run on either and
 * check 3 stays not run.
 *
 * Fix round 1 (task 636, 2026-12-05): the runtime now matches AN 0.85.0's internals that the
 * baselines' runtime tests exercise (hypeman H1 and anthropic A3, re-filed from "runtime vintage" to a
 * runtime divergence from stainlex's own cited edition), so anthropic drops by A3's 9 and hypeman by
 * 8. Hypeman's 9 left are all `tests/qs/*`: the vendored `internal/qs` that M2-Q38 chose not to write,
 * which needs a ruling. Hypeman's check 2 drops by 4: a `required: true` body keeps the params
 * argument required (instances.start and .update).
 *
 * Fix round 2 (2026-12-05): TypeScript vendors qs (`internal/qs`) for an SDK with a non-primitive query
 * parameter (trigger UNCONFIRMED: hypeman ships it, anthropic 0.85.0 and believe `e335bef3` do not),
 * which clears all 9 of hypeman's `tests/qs/*` rows; their 116 tests pass on the pin's toolchain. The
 * compile step then reached `src/internal/detect-platform.ts` TS2559 (and `internal/ws/browser-socket.ts`
 * has the same fault): `typeof globalThis` against an all-optional globals type, under the pin's
 * `@types/node` 20, which declares no global `navigator` or `WebSocket`. Both now read the globals as
 * AN 0.85.0 does, with module-level `declare const`, and `runtime-type-floor.spec.ts` type-checks the
 * runtime against that `@types/node`. So hypeman's check 1 passes: its jest suite runs on the new SDK
 * as on the baseline (377 passed, 81 skipped). Check 3 now runs and finds 1 difference: the baseline's
 * tests send no request (H6, hypeman's mock tests are disabled upstream), which is expected and owned by
 * phase 3 (D108). Check 2's 140 are left for the next round.
 *
 * Fix round 4 (task 639, 2026-12-05): the client's hooks name their parameters as AN 0.85.0 and hypeman do
 * (`inputOptions`, `options`, `request`, the destructured `{ url, options }` and `{ values, nulls }`), and a
 * camelCase path parameter takes its initialisms (`snapshotID`, `volumeID`). Hypeman's check 2 drops by 16
 * (140 to 124) and anthropic's by 8 (1897 to 1889). The rest of hypeman's check 2 is listed with its evidence in
 * `typescript-output-observed-2.md` (rows H-M7 3 to 14).
 *
 * Fix round 4b (task 639, 2026-12-05): one environment writes no `environment` option, one security scheme no
 * per-scheme helper, and an SDK with no pagination no `getAPIList`/`requestAPIList` and no page machinery (H, I,
 * G); a model named like its own resource's class keeps its name and merges with the class (H `Resources`, the
 * shared model, so hypeman-go loses its `Resources2` rows too); and without `enable_treeshaking` no
 * `Base<Client>` is written (ruling 3: the split does not follow the config edition, and the newest pin with a
 * client, openai-node 7.0.0 `cf810ed5`, has none). Hypeman's check 2 drops from 124 to 80; one row is new, an
 * unmasked one (`Hypeman.Resources#gpu` lacks the `| null` of its nullable `$ref`, hidden behind `Resources2`
 * before). Anthropic's rises from 1889 to 1963: 76 rows of AN's `BaseAnthropic` split, its older form, recorded as
 * measured version differences in the M3 list (`surface-classification.ts`, `client-base-split`), and
 * `Anthropic#apiKeyAuth` (its derived config has one security scheme, a config input), less 3 (its
 * `ClientOptions#environment` and two `BaseAnthropic` member rows the split carried). The rest of hypeman's check 2
 * is listed in the task-639 TS round 4b report and rows H-M7 12 to 17.
 *
 * Parity round 5 (task ants5, 2026-12-06): anthropic's check 1 drops from 41 to 39. The harness's catch-all `*` path
 * mapping never applied a package's `typesVersions`, which AN's own `moduleResolution: node` applies on a
 * `node_modules` lookup, so `@modelcontextprotocol/sdk/types.js` now resolves through it; the generated tsconfig
 * already names AN's `module: commonjs` and `moduleResolution: node` (AN-M7 11). `src/tools` is laid as custom code
 * (AN-M7 10). Neither unmasked a row. The 39 left cannot reach 0 by a stainlex fix: 12 are AN's hand-written members
 * inside generated files (`stream`, `parse`, `toolRunner`, `ToolError`, `BetaToolRunner`, `APIError#type`; AN-M7 12,
 * M3 rules `hand-written-methods` and `error-type-field`) and 16 the implicit-`any` rows that cascade from them; 8 are
 * names only the real config gives (`BetaRawMessageStreamEvent`, `BetaMessageParam`, `BetaToolUnion`,
 * `BetaToolResultBlockParam`, `completions`; `api-md-name-without-component`, OD-51.1); and 3 are `nock`, which D106
 * did not ratify, and its two implicit-`any` rows. So check 3 still does not run.
 * Check 2 drops by 3 (1963 to 1960) and hypeman's by 1 (80 to 79): a component that is itself nullable is declared
 * without `null` and each object property that `$ref`s it takes it (AN, hypeman-ts, anthropic-sdk-python and hypeman-go agree,
 * AN-M7 9), in the shared model. Every other check 2 row is absorbed by the M3 list's configInput, phase2 and
 * versionDifference classes; none is an unclassed fix row.
 *
 * Parity round 5, fix rounds 1 and 2 (2026-12-06): the rule applies only to a nullable component used solely as
 * object properties, the one case the pins show. A component with any other use keeps the form before round 5 (its
 * declaration nullable, no use doubling it; UNCONFIRMED), so no position loses its null. No count moves. By user
 * decision D111, anthropic's open rows are owned by phase 3: its check 1 cannot be cleared by a stainlex fix, `nock`
 * is not seeded, and hypeman-ts stays the tier A TypeScript fixture.
 *
 * H5 (2026-12-06): hypeman-ts check 2 drops by 6 (79 to 73). A `text/event-stream` response with no `streaming`
 * block now always streams in TypeScript, as hypeman-ts writes `instances.logs` and `builds.events`
 * (`APIPromise<Stream<InstanceLogsResponse>>`, `APIPromise<Stream<BuildEvent>>`, `stream: true`, the query
 * argument `| undefined = {}`; `src/resources/instances/instances.ts:128-139,790`, `src/resources/builds.ts:50-61`,
 * `api.md:48,58,197@22f83f9d`; H-M7 5 and 18): the two methods' signatures, each read on its class and through the
 * client (4 rows), and the two `InstanceLogsResponse` exports. That clears the last config-input fix row (`api-md-name-without-component`).
 * anthropic-ts does not move.
 */
export const typescriptParityExpectations: readonly IParityExpectation[] = [
  {
    fixtureId: 'anthropic-sdk-typescript-0.85.0',
    refusingCodes: [],
    checkStatuses: compileFailedStatuses,
    // Check 2: 1960 → 1959 (expected, not measured, 2027-01-02): `Anthropic.toFile`, as on hypeman-ts.
    differenceCounts: [39, 1959, 0],
    owner: phase3Owner,
    ownerReason: anthropicTypescriptReownedReason,
    ownersByCheck: [],
  },
  {
    fixtureId: 'isaacus-typescript-3c85fd30',
    // 4 to 5 since task 520-P ships Python: its build of the same config now reports
    // `targets.python.readme_title` (F34) beside the four target-free and TypeScript keys. 5 → 3 (task
    // 1374, measured 2026-12-23): that key is honoured (1a42f7cdb) and so is `organization.github_org`.
    // 3 → 2 (task 1375): `openapi.code_samples` is a Note, as it changes the published spec, not the SDK.
    // 2 → 1 (M9 task 740): `mcp_server` is honoured; left: `readme.example_requests.nested_params.response_property`.
    // 1 → 0 (F46 T4, measured 2027-01-01): that key is honoured (F34), so the build writes the SDK.
    // First measurement, 2027-01-01: [2, 23, 0], check 3 not run. Check 1's two rows were the harness's own:
    // it also ran the two commands that check the MCP server's package, with their folder's token unfilled.
    // `createTypescriptWriterCheck` leaves them out since, and the SDK's own compile had no row, so its
    // old tests run. Second measurement, the same day, at `34c5a7f32`: [3, 23, 1]. Check 3's row is that the
    // baseline's tests send no request, as isaacus's Python tests do. Check 1's three are
    // `tests/stringifyQuery.test.ts`: the pin throws for a list, an object and a date in the query, and stainlex
    // wrote them. An SDK whose query parameters are plain values alone refuses them since (F19), so check 1
    // passes, measured at `e38c25ead` (2027-01-02). Check 2's 23 are measured: 12 `requestID` of the errors, 6 of
    // `APIPromise`, `_options`, `toFile`, `stringifyQuery` and 2 of `__streamClass`. 23 → 22 (expected, not
    // measured, 2027-01-02): the surface reader reads `typeof toFile` as the function, so `toFile` is no row.
    refusingCodes: [],
    checkStatuses: [ParityCheckStatus.passed, ParityCheckStatus.failed, ParityCheckStatus.failed],
    differenceCounts: [0, 22, 1],
    owner: phase3Owner,
    ownerReason: isaacusReason,
    ownersByCheck: [],
  },
  {
    fixtureId: 'hypeman-ts-22f83f9d',
    refusingCodes: [],
    // Check 3's one difference is H6, owned by phase 3 (D108); check 2's are the fix rounds'.
    // Check 2: 73 → 61 (2026-12-24, M18 task 1325): the map `credentials` holds the named
    // `InstanceCreateParams.Credentials` as the pin does, so its 12 rows (the property's type and the
    // removed `Credentials`, `Inject`, `As` and `Source` with their fields) are gone.
    // 2027-01-01 (F46 T3): its mock tests, switched on apart from these three checks, sent 81 requests
    // with 8 differences, all one: the pin sends `Accept: */*` on a `DELETE` that returns nothing and
    // stainlex sent `application/json`. The TypeScript writer sends `*/*` since.
    // 2027-01-01, measured at `34c5a7f32`: 61 → 50. The model `SnapshotSchedule` keeps its name beside the
    // sub-resource class of that name (H-M7 7), which was 11 rows. The two `createFromArchive` rows stay:
    // the body takes all that the pin's does, and an `Uploadable` too (H-M7 4). The rest are 27 of the
    // `…Param` types, 12 `requestID`, 6 of `APIPromise`, `_options`, `toFile` and `Resources`. 50 → 49 (expected, not
    // measured, 2027-01-02): `toFile` is no row, as on isaacus.
    checkStatuses: [ParityCheckStatus.passed, ParityCheckStatus.failed, ParityCheckStatus.failed],
    differenceCounts: [0, 49, 1],
    owner: null,
    ownerReason: null,
    ownersByCheck: [
      { check: ParityCheckKind.wire, owner: phase3Owner, ownerReason: wireReownedReason },
    ],
  },
  {
    fixtureId: 'grid-js-sdk-f876a478',
    // Task 636 (Python part): its README pagination slot, with no paginated method, is a Warning now.
    // Task 1375: `Config/NotYetHonoured` 2 → 1, as `openapi.code_samples` is a Note (F36, F2).
    refusingCodes: [
      { code: 'Config/NotYetHonoured', count: 1 },
      { code: 'Pagination/MissingProperty', count: 1 },
      { code: 'Unsupported/NotYetWritten', count: 45 },
    ],
    checkStatuses: [],
    differenceCounts: [],
    owner: phase3Owner,
    ownerReason: phase3Reason,
    ownersByCheck: [],
  },
];
