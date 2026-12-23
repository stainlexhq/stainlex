import {
  createStainlexCore,
  CryptoRandom,
  EnvService,
  type IConformanceReport,
  type IStainlexCore,
  resolvePythonRuntimeLeg,
  ScenarioOutcomeKind,
  SystemClock,
} from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { repositoryRoot } from './e2e-support.js';
import {
  describePrereleaseInterpreter,
  requirePythonWheelhouse,
} from '../../tools/seed-python-wheelhouse.mjs';

/**
 * M5a gates 425 and 426, end to end (`f22-acceptance-1`): `stainlex conformance --target python` over
 * every shipped scenario, on one leg of the runtime matrix, offline from the seeded wheelhouse, on the
 * sync and the async client.
 *
 * @remarks
 * - The leg is {@link runtimeLeg}: the seeded CPython and the Pydantic major that
 *   `STAINLEX_PYTHON_VERSION` and `STAINLEX_PYDANTIC_MAJOR` name, which the conformance driver's
 *   prepare commands follow; 3.14 with Pydantic v2 (gate 425) when they are unset. `pnpm check:matrix`
 *   runs this suite once per Python leg (task 426): 3.14 × v2, 3.9 × v2 and 3.9 × v1. Every leg
 *   asserts the same counts and the same exception list.
 * - The run is `--isolated`, so it never shares `packages/conformance/.fixtures/` with the
 *   TypeScript conformance suite.
 * - The gate's floors (plan task 425): per variant 0 `fail`, `notWritten` the 11 webhook and 4
 *   WebSocket scenarios, and `pass + divergence` ≥ 101. Ruling ON-65 re-owns on F22 the shapes no
 *   pinned Python SDK shows and lists their scenarios `notWritten`; "the gate's `notWritten ≤ 15`
 *   then rises by exactly the listed rows". The scenarios are a fixed set, so by the controller's
 *   ruling on gate 425 (fix round 1) the floor is every written scenario covered: per variant,
 *   `pass + divergence` is exactly the {@link scenarioCount} scenarios less the `notWritten` and
 *   `notApplicable` ones (85 on `sync`, 86 on `async`; task 1381's five pagination scenarios added
 *   one written; `f19-query-and-body` joined in task py-writer-gaps, 2026-12-06,
 *   `f19-whole-body-array` in task 1324 and `f13-offset` in task 1326), and every variant has a
 *   result for each.
 * - `notApplicable` is the 4 browser-only scenarios, and `errors/f16-acceptance-4` for `sync` only:
 *   the sync client has no cancellation surface (dated ruling of 2026-11-14 on task 425).
 * - A full run takes about two minutes on Windows, so the suite has its own limit.
 */

/** How long the conformance run may take: the 11 Python fixtures each build a venv and an SDK. */
const conformanceTimeoutMs = 900_000;

/** The shipped scenarios, each with one result per run variant. */
const scenarioCount = 133;

/** The webhook (owned by phase 3, ON-49) and WebSocket (task 416) scenarios, `notWritten`. */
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
 * The scenarios whose shape no pinned Python SDK shows, re-owned on F22 (ON-65) and left on the
 * fixture the writer refuses when gate 425 split the shared fixtures, each `notWritten` with its F22
 * reason in its scenario file.
 */
const reownedScenarioIds: readonly string[] = [
  // client-core: server variables and an option default (task 435)
  'f10-acceptance-5',
  'f10-server-variable',
  // auth-shared-header: a second scheme on the authorization header (task 438)
  'f11-shared-header',
  // pagination: the cursor_url, offset without a total, page_number, fake_page and continuing
  // schemes (task 434), each on its own single-scheme fixture since task 1381, lifted by its task
  // (1383 to 1388); the offset scheme with a total is written since task 1326
  'f13-acceptance-3',
  'f13-acceptance-4-b',
  'f13-cursor-header',
  'f13-cursor-url-query-authoritative',
  'f13-fake-page',
  'f13-nested-cursor',
  'f13-offset-no-total',
  'f13-page-number',
  'f13-page-number-no-fields',
  // streaming-default and streaming-handlers: a stream no param switches on (task 437)
  'f14-acceptance-2',
  'f14-acceptance-3',
  'f14-default-fallthrough',
  'f14-error-property',
  'f14-handler-continue',
  'f14-unmatched-skipped',
  // uploads: a form-urlencoded body (task 438)
  'f15-form-space',
  'f15-form-urlencoded',
  // serialisation: a sent default (task 425), a constant and a header parameter (task 436)
  'f19-acceptance-3-b',
  'f19-const-filled',
  'f19-header-parameter',
  // parameters (M18 tasks 1330, 1331, 1334, 1335 and 1420's fixture): its header parameter refuses the fixture
  'f15-binary-body-query',
  'f19-array-body',
  'f19-header-optional',
  'f19-integer-path',
  'f19-query-beside-body',
];

/** The scenarios that do not apply to Python, by run variant. */
const notApplicableScenarioIds: Readonly<Record<string, readonly string[]>> = {
  sync: [
    'f14-websocket-browser-exchange',
    'f14-websocket-browser-reconnect',
    'f16-acceptance-4',
    'f21-acceptance-6',
    'f21-browser-dangerous-allow',
  ],
  async: [
    'f14-websocket-browser-exchange',
    'f14-websocket-browser-reconnect',
    'f21-acceptance-6',
    'f21-browser-dangerous-allow',
  ],
};

/** The two run variants, each a suffix `@default/<variant>` of a result id. */
const runVariants: readonly string[] = ['sync', 'async'];

/** The leg this run is on, from the variables `pnpm check:matrix` sets. */
const runtimeLeg = resolvePythonRuntimeLeg(new EnvService().resolveProcessEnvironment());

/** Why this suite cannot run: Pydantic v2 on a prerelease seeded interpreter; otherwise `null`. */
const prereleaseReason =
  runtimeLeg.pydanticMajor === 2
    ? describePrereleaseInterpreter(repositoryRoot, runtimeLeg.pythonVersion)
    : null;

/** The leg, as the gate's title names it. */
const legName = `${runtimeLeg.pythonVersion} × Pydantic v${String(runtimeLeg.pydanticMajor)}`;

/** The gate's title, carrying the skip reason when there is one. */
const gateTitle =
  prereleaseReason === null
    ? `f22-acceptance-1 (matrix, ${legName})`
    : `f22-acceptance-1 (matrix, ${legName}) (skipped: ${prereleaseReason})`;

/**
 * Lists the scenario ids of one variant's results with an outcome.
 *
 * @param report - the conformance report.
 * @param variant - `sync` or `async`.
 * @param outcomes - the outcomes to select.
 * @returns the scenario ids, without their variant suffix, sorted.
 */
function listScenarioIds(
  report: IConformanceReport,
  variant: string,
  outcomes: readonly ScenarioOutcomeKind[],
): string[] {
  const suffix = `@default/${variant}`;
  return report.results
    .filter(({ id, outcome }) => id.endsWith(suffix) && outcomes.includes(outcome))
    .map(({ id }) => id.slice(0, -suffix.length))
    .sort();
}

describe.skipIf(prereleaseReason !== null)('M5a gate 425: Python conformance green', () => {
  let core: IStainlexCore;
  let report: IConformanceReport;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    core = createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });
    report = await core.runConformance({
      target: 'python',
      scenarioPatterns: null,
      runtime: null,
      isIsolated: true,
      buildVariant: null,
    });
  }, conformanceTimeoutMs);

  afterAll(async () => {
    await core.stop();
  });

  it.each(runVariants)(`${gateTitle}: %s`, (variant) => {
    const failing = report.results.filter(
      ({ id, outcome }) => id.endsWith(`/${variant}`) && outcome === ScenarioOutcomeKind.fail,
    );
    const covered = listScenarioIds(report, variant, [
      ScenarioOutcomeKind.pass,
      ScenarioOutcomeKind.divergence,
    ]);

    expect(failing).toEqual([]);
    expect(listScenarioIds(report, variant, [ScenarioOutcomeKind.notWritten])).toEqual(
      [...phase3ScenarioIds, ...reownedScenarioIds].sort(),
    );
    expect(listScenarioIds(report, variant, [ScenarioOutcomeKind.notApplicable])).toEqual(
      notApplicableScenarioIds[variant],
    );
    expect(report.results.filter(({ id }) => id.endsWith(`@default/${variant}`))).toHaveLength(
      scenarioCount,
    );
    expect(covered).toHaveLength(
      scenarioCount -
        phase3ScenarioIds.length -
        reownedScenarioIds.length -
        (notApplicableScenarioIds[variant]?.length ?? 0),
    );
  });

  it('the run passes, with every contract row covered or excepted', () => {
    expect(report.isFailing).toBe(false);
    expect(report.uncoveredRows).toEqual([]);
    expect(report.exceptedRows).toEqual(['webhooks']);
  });
});
