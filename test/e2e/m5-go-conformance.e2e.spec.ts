import {
  createStainlexCore,
  CryptoRandom,
  type IConformanceReport,
  type IStainlexCore,
  ScenarioOutcomeKind,
  SystemClock,
} from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { planGoSeed, requireGoModuleCache } from '../../tools/seed-go-modules.mjs';
import { readEnvironmentVariable } from './e2e-runtime-matrix.js';
import { repositoryRoot, withoutMcpRow } from './e2e-support.js';

/**
 * M5b gates 463 and 464, end to end (`f23-acceptance-1`, v2 then v1): `stainlex conformance
 * --target go --build-variant <v2|v1>` over every shipped scenario, offline from the seeded module
 * proxy, on the `go` on `PATH` (1.27.3), or the `GOTOOLCHAIN` a `pnpm check:matrix` cell names in
 * `STAINLEX_MATRIX_GO`, on the surface it names in `STAINLEX_MATRIX_GO_SURFACE` (both when unset). These remarks are v2's; v1's are on its `describe`.
 *
 * @remarks
 * - The run is `--isolated`, so it never shares `packages/conformance/.fixtures/`.
 * - **The floor is the evidence ceiling (D105), not the planned 101.** Every scenario has a result.
 *   There are 0 `fail`, and `pass + divergence` is the 92 scenarios whose shape a pinned Stainless Go
 *   SDK shows on v2, that the contract writes as private behaviour, or that M18 writes UNCONFIRMED.
 * - **`notWritten` (46), each in its scenario file with its owner:**
 *   - the 11 webhook and 4 WebSocket scenarios (phase 3, task 459);
 *   - `f11-shared-header` (458-P concern 3);
 *   - the 27 serialisation and uploads scenarios re-owned to phase 3 on v2 (D105;
 *     `f19-query-and-body` joined on its fixture's refusal in task py-writer-gaps, 2026-12-06;
 *     `f13-offset` moved to its own `pagination-offset` fixture and passes since task 1336; task
 *     1381 gave each `f13-*` scenario a fixture of its own scheme and added five, and
 *     `f13-acceptance-2` and `f13-acceptance-4-a` pass on `pagination-cursor-page`; tasks 1390 to
 *     1398 lifted the rest, so no pagination scenario remains here);
 *   - the 3 client behaviours no pin shows (D105).
 * - **`divergence` (18):** each is pinned in its scenario file (`f13-acceptance-3` since the
 *   Link-header ruling: Go merges the `rel="next"` query over the request's, as its field form and the
 *   pinned Python base client do). `f13-backward` passes since R-G: a `cursor_id` list pages back.
 * - **`notApplicable` (4):** the browser-only scenarios.
 * - `retries/f20-acceptance-2` failed under full-run load, consistent with a driver spawn blocking
 *   the runner's event loop while a retry arrived. Gaps now run from the server's answer and pass
 *   only inside the exact band; a gap a measured stall may explain re-runs the scenario, up to 2
 *   times, and otherwise fails as inconclusive (F12 note of 2026-12-04). The band is not widened
 *   (ruling 6 on task 463).
 */

/**
 * The one surface a `pnpm check:matrix` cell runs, from `STAINLEX_MATRIX_GO_SURFACE`; unset runs both,
 * as `pnpm test:e2e` and the 1.22 matrix rerun of `m5-go-checks.e2e.spec.ts` do.
 */
const matrixGoSurface = readEnvironmentVariable('STAINLEX_MATRIX_GO_SURFACE');
if (!['', 'v1', 'v2'].includes(matrixGoSurface)) {
  throw new Error(
    `STAINLEX_MATRIX_GO_SURFACE is ${matrixGoSurface}; it takes v1 or v2, or is unset.`,
  );
}
const isV2Skipped = matrixGoSurface === 'v1';
const isV1Skipped = matrixGoSurface === 'v2';

/** How long the conformance run may take: about thirty Go fixtures each build an SDK and a driver. */
const conformanceTimeoutMs = 1_800_000;

/** The shipped scenarios, each with one result on v2. */
const scenarioCount = 142;

/**
 * How many scenarios pass on v2 (D105; `f13-offset` since task 1336 on `pagination-offset`;
 * `f19-integer-path`, `f19-header-optional`, `f19-array-body` and `f15-binary-body-query` since M18
 * tasks 1330, 1331, 1334 and 1335; `f13-acceptance-2` and `f13-acceptance-4-a` since task 1381 on
 * `pagination-cursor-page`; the four `cursor_id` scenarios since task 1391; the other written
 * pagination forms since tasks 1392 to 1398, `f13-body-location` last, through 1398's
 * body-preserving clone; `f19-query-beside-body` since M18 task 1420; `f19-whole-body-array` since M18
 * task 1425, ruling R37; `f13-backward` since R-G, and six scenarios of the M10 conformance fixes).
 */
const passCount = 74;

/** The webhook (task 459, ON-50) and WebSocket (task 459) scenarios, owned by phase 3. */
const phase3ScenarioIds: readonly string[] = [
  'f14-acceptance-5',
  'f14-websocket-exchange',
  'f14-websocket-header-key',
  'f14-websocket-no-reconnect-1000',
  'f17-acceptance-1',
  'f17-acceptance-2',
  'f17-acceptance-3',
  'f17-acceptance-4',
  'f17-acceptance-5',
  'f17-missing-header',
  'f17-no-headers',
  'f17-no-key',
  'f17-unknown-event',
  'f17-utf8-key',
  'f17-wrong-key',
];

/**
 * The scenarios whose shape no pinned Stainless Go SDK shows on v2, re-owned to phase 3 (D105, the
 * task 463 evidence survey), and `f11-shared-header` (458-P concern 3).
 */
const reownedScenarioIds: readonly string[] = [
  // auth-shared-header: two schemes on one header (458-P concern 3)
  'f11-shared-header',
  // client-core and client-quiet-static: an option default, a server variable, omit_stainless_headers
  'f10-acceptance-5',
  'f10-server-variable',
  'f18-acceptance-5-b',
  // uploads, uploads-files and uploads-files-repeat
  'f15-acceptance-1',
  'f15-acceptance-2',
  'f15-acceptance-3',
  'f15-acceptance-4',
  'f15-acceptance-5',
  'f15-binary-body',
  'f15-download-complete',
  'f15-form-space',
  'f15-form-urlencoded',
  'f15-nested-object',
  'f15-null-in-form',
  'f15-text-body',
  'f15-text-response',
  // serialisation, serialisation-plain and serialisation-plain-repeat-dots
  'f19-acceptance-1-a',
  'f19-acceptance-1-b',
  'f19-acceptance-2-a',
  'f19-acceptance-2-b',
  'f19-acceptance-3-a',
  'f19-acceptance-3-b',
  'f19-acceptance-4',
  'f19-acceptance-5',
  'f19-const-filled',
  'f19-header-parameter',
  'f19-query-and-body',
  'f19-query-boolean-date',
  'f19-query-null-omitted',
  'f19-unknown-fields-kept',
];

/** The pinned Go divergences, each in its scenario file. */
const divergenceScenarioIds: readonly string[] = [
  'f10-acceptance-2',
  'f10-acceptance-4',
  'f12-acceptance-3',
  'f12-acceptance-5',
  'f12-method-timeout-retried',
  'f13-acceptance-3',
  'f14-acceptance-2',
  'f14-acceptance-4',
  'f16-acceptance-1',
  'f16-acceptance-2',
  'f16-last-attempt',
  'f16-message-forms',
  'f16-status-every-attempt',
  'f18-acceptance-4',
  'f18-acceptance-5-a',
  'f18-log-oauth-token-request',
  'f18-log-query-api-key',
  'f18-log-secret-fields',
];

/** The browser-only scenarios, which do not apply to Go. */
const notApplicableScenarioIds: readonly string[] = [
  'f14-websocket-browser-exchange',
  'f14-websocket-browser-reconnect',
  'f21-acceptance-6',
  'f21-browser-dangerous-allow',
];

/** The suffix of every v2 result id. */
const resultIdSuffix = '@v2/default';

/**
 * How many scenarios pass on v1 (D105, amended by tasks 464, 464-P, 1336, 1330, 1331, 1334, 1335,
 * 1381, 1390 to 1398 and 1420, and by the M10 conformance fixes as v2's is).
 */
const v1PassCount = 61;

/** The suffix of every v1 result id. */
const v1ResultIdSuffix = '@v1/default';

/** The streaming scenarios, notWritten on v1: no pinned v1 Go SDK streams (tasks 440 and 456). */
const v1StreamingScenarioIds: readonly string[] = [
  'f14-acceptance-1',
  'f14-acceptance-2',
  'f14-acceptance-3',
  'f14-acceptance-4',
  'f14-default-fallthrough',
  'f14-error-before-stream',
  'f14-error-property',
  'f14-handler-continue',
  'f14-jsonl',
  'f14-jsonl-unconfigured',
  'f14-retry-before-stream',
  'f14-sse-fields',
  'f14-unmatched-skipped',
  'f14-user-break',
];

/**
 * The scenarios written on v2 but not on v1: `f19-whole-body-array` (fixture `serialisation-whole-body`), whose
 * list body with no `body_param_name` v2 writes since M18 task 1425 (ruling R37) and v1 refuses beside its keyword
 * path parameter.
 */
const v1OnlyReownedScenarioIds: readonly string[] = ['f19-whole-body-array'];

/** The v2 divergences whose scenarios are notWritten on v1: two streams. */
const v2OnlyDivergenceIds: readonly string[] = ['f14-acceptance-2', 'f14-acceptance-4'];

/**
 * Lists the scenario ids of one build variant's results with one outcome.
 *
 * @param report - the conformance report.
 * @param outcome - the outcome to select.
 * @param suffix - the variant suffix of the results to select, v2's by default.
 * @returns the scenario ids, without their variant suffix, sorted.
 */
function listScenarioIds(
  report: IConformanceReport,
  outcome: ScenarioOutcomeKind,
  suffix: string = resultIdSuffix,
): string[] {
  return report.results
    .filter((result) => result.id.endsWith(suffix) && result.outcome === outcome)
    .map(({ id }) => id.slice(0, -suffix.length))
    .sort();
}

/**
 * Runs `stainlex conformance --target go --build-variant <buildVariant> --isolated` over every
 * shipped scenario, offline from the seeded module proxy, on the `go` on `PATH` or the
 * `GOTOOLCHAIN` a matrix cell names.
 *
 * @param core - the core to run on.
 * @param buildVariant - the build variant, `v1` or `v2`.
 * @returns the report.
 */
async function runGoConformance(
  core: IStainlexCore,
  buildVariant: string,
): Promise<IConformanceReport> {
  requireGoModuleCache(repositoryRoot);
  // The driver compile inherits stainlex's environment, so the offline module proxy is set there.
  for (const [name, value] of Object.entries(planGoSeed(repositoryRoot).offlineEnv)) {
    vi.stubEnv(name, value);
  }
  const matrixGoVersion = readEnvironmentVariable('STAINLEX_MATRIX_GO');
  if (matrixGoVersion !== '') {
    vi.stubEnv('GOTOOLCHAIN', `go${matrixGoVersion}`);
  }
  const report = await core.runConformance({
    target: 'go',
    scenarioPatterns: null,
    runtime: null,
    isIsolated: true,
    buildVariant,
  });
  return withoutMcpRow(report);
}

describe.skipIf(isV2Skipped)('M5b gate 463: Go v2 conformance green', () => {
  let core: IStainlexCore;
  let report: IConformanceReport;

  beforeAll(async () => {
    core = createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });
    report = await runGoConformance(core, 'v2');
  }, conformanceTimeoutMs);

  afterAll(async () => {
    await core.stop();
    vi.unstubAllEnvs();
  });

  it('f23-acceptance-1 (v2, 1.27.3)', () => {
    const failing = report.results.filter(({ outcome }) => outcome === ScenarioOutcomeKind.fail);

    expect(failing).toEqual([]);
    expect(report.results).toHaveLength(scenarioCount);
    expect(report.results.every(({ id }) => id.endsWith(resultIdSuffix))).toBe(true);
    expect(listScenarioIds(report, ScenarioOutcomeKind.notWritten)).toEqual(
      [...phase3ScenarioIds, ...reownedScenarioIds].sort(),
    );
    expect(listScenarioIds(report, ScenarioOutcomeKind.divergence)).toEqual(divergenceScenarioIds);
    expect(listScenarioIds(report, ScenarioOutcomeKind.notApplicable)).toEqual(
      notApplicableScenarioIds,
    );
    expect(listScenarioIds(report, ScenarioOutcomeKind.pass)).toHaveLength(passCount);
    // F20 acceptance 4 (task 470): the per-method timeout fires, and `cards.retrieve` survives it
    // and sends no `x-stainless-timeout`.
    expect(listScenarioIds(report, ScenarioOutcomeKind.pass)).toContain('f12-acceptance-6');
  });

  it('the run passes, with every contract row covered or excepted', () => {
    expect(report.isFailing).toBe(false);
    expect(report.uncoveredRows).toEqual([]);
    // `serialisation` is covered since f19-integer-path and f19-header-optional pass (M18 tasks
    // 1330, 1331), `pagination` since f13-offset passes (task 1336), and `uploads` since
    // f15-binary-body-query passes (task 1335).
    expect(report.exceptedRows).toEqual(['webhooks']);
  });
});

/**
 * M5b gate 464 (`f23-acceptance-1`, v1): the same run on `--build-variant v1`. The floor is the v1
 * evidence ceiling (D105, amended by tasks 464, 464-P, 1336, 1330, 1331, 1334, 1335, 1381, 1390
 * to 1398 and 1420, and by the M10 conformance fixes): 61 pass and 16 divergence, 0 fail.
 *
 * @remarks
 * - **`notWritten` (61):** v2's 46, plus the 14
 *   streaming scenarios (no v1 pin streams) and `f19-whole-body-array` (v2 writes it since task 1425). Since task 1390 v1 writes a next cursor with
 *   `has_next_page`, so `basic` and `pagination-cursor-page` build. On v1 the other pagination,
 *   serialisation and uploads scenarios carry their own `buildVariant: v1` reasons from the task 464
 *   v1 survey of K, L and O.
 * - **`f13-acceptance-5` passes:** task 464-P writes L's `cursor_id` page and K's next-cursor pages;
 *   `f13-offset` passes on both surfaces since task 1336 writes the offset page, and
 *   `f13-nested-cursor` on v1 since task 1381 gave it K's nested next-cursor form.
 * - **`divergence` (16):** v2's 18 less the two streams that are notWritten on v1. Each scenario
 *   file cites O for v1 too.
 */
describe.skipIf(isV1Skipped)('M5b gate 464: Go v1 conformance green', () => {
  let core: IStainlexCore;
  let report: IConformanceReport;

  beforeAll(async () => {
    core = createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });
    report = await runGoConformance(core, 'v1');
  }, conformanceTimeoutMs);

  afterAll(async () => {
    await core.stop();
    vi.unstubAllEnvs();
  });

  it('f23-acceptance-1 (v1, 1.27.3)', () => {
    const failing = report.results.filter(({ outcome }) => outcome === ScenarioOutcomeKind.fail);
    const notWritten = [
      ...phase3ScenarioIds,
      ...reownedScenarioIds,
      ...v1OnlyReownedScenarioIds,
      ...v1StreamingScenarioIds,
    ];

    expect(failing).toEqual([]);
    expect(report.results).toHaveLength(scenarioCount);
    expect(report.results.every(({ id }) => id.endsWith(v1ResultIdSuffix))).toBe(true);
    expect(listScenarioIds(report, ScenarioOutcomeKind.notWritten, v1ResultIdSuffix)).toEqual(
      notWritten.sort(),
    );
    expect(listScenarioIds(report, ScenarioOutcomeKind.divergence, v1ResultIdSuffix)).toEqual(
      divergenceScenarioIds.filter((id) => !v2OnlyDivergenceIds.includes(id)),
    );
    expect(listScenarioIds(report, ScenarioOutcomeKind.notApplicable, v1ResultIdSuffix)).toEqual(
      notApplicableScenarioIds,
    );
    expect(listScenarioIds(report, ScenarioOutcomeKind.pass, v1ResultIdSuffix)).toHaveLength(
      v1PassCount,
    );
    expect(listScenarioIds(report, ScenarioOutcomeKind.pass, v1ResultIdSuffix)).toContain(
      'f12-acceptance-6',
    );
  });

  it('the v1 run passes, with every contract row covered or excepted', () => {
    expect(report.isFailing).toBe(false);
    expect(report.uncoveredRows).toEqual([]);
    // `pagination` is covered on v1 since f13-acceptance-5 passes (task 464-P), and `uploads` since
    // f15-binary-body-query passes (M18 task 1335).
    expect(report.exceptedRows).toEqual(['streaming', 'webhooks']);
  });
});
