import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  coveringScenarioOutcomes,
  createStainlexCore,
  CryptoRandom,
  type IConformanceReport,
  type IStainlexCore,
  ScenarioOutcomeKind,
  SystemClock,
} from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type IDocumentedItemScenario,
  resolveSuiteScratchRoot,
  testTimeoutMs,
  withoutMcpRow,
} from './e2e-support.js';
import { toCacheConformanceDirectories } from '../../apps/cli/src/constants/conformance-directories.constant.js';
import { scenariosDirectory } from '../../packages/conformance/src/index.js';

/**
 * M2a conformance, end to end (harness plan task 19, F20): every scenario under
 * `packages/conformance/scenarios/<row>/<id>.yml` runs through `runConformance` against the
 * TypeScript target, each against the SDK the pipeline builds from its fixture. The run is
 * unfiltered, so the runner's row audit runs too: every contract row needs a passing scenario, and
 * every documented item its own (F20 acceptance 1, M2b task 85).
 *
 * There is one `it` per scenario id, read from the scenarios directory when the file is collected,
 * so adding a scenario needs no edit here (plan page, "Adding a scenario"). `vitest run --project e2e
 * -t <id>` runs one. The run happens once, in `beforeAll`, with the CLI's directories: the fixtures'
 * SDKs are built under this suite's cache directory, `<scratch>/conformance/.fixtures/`, never under
 * the package (release 0.1, D-6), and left there on purpose, because a second run in the same checkout
 * must pass without any cleanup (Review Focus 4). So this file runs without `isIsolated` (OD-68(b)),
 * and is the one e2e file that reuses its built fixtures: the others run conformance `--isolated`, so
 * the e2e files can run in parallel with this one.
 */

/** The file extension of a scenario. */
const scenarioExtension = '.yml';

/** The row of the generated MCP server, which `mcp-conformance` runs. */
const mcpRow = 'mcp';

/**
 * Lists every scenario id but the MCP server's, `<id>` of `scenarios/<row>/<id>.yml`, synchronously, so Vitest can
 * declare one test per id when it collects the file.
 *
 * @returns the ids, sorted by code unit.
 */
function listScenarioIds(): string[] {
  return readdirSync(scenariosDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== mcpRow)
    .flatMap((row) => readdirSync(join(scenariosDirectory, row.name)))
    .filter((fileName) => fileName.endsWith(scenarioExtension))
    .map((fileName) => fileName.slice(0, -scenarioExtension.length))
    .sort();
}

const scenarioIds = listScenarioIds();

/**
 * How many acceptance criteria each M2a feature has (M2a protocol plan, Task 57): F10, F11, F12, F13,
 * F16, F18 and F19.
 */
const m2aAcceptanceCounts: ReadonlyMap<string, number> = new Map([
  ['f10', 5],
  ['f11', 5],
  ['f12', 6],
  ['f13', 5],
  ['f16', 4],
  ['f18', 5],
  ['f19', 5],
]);

/**
 * Lists every M2a acceptance criterion id, `<feature>-acceptance-<n>`.
 *
 * @returns the ids, in feature then criterion order.
 */
function listM2aAcceptanceIds(): string[] {
  return [...m2aAcceptanceCounts].flatMap(([feature, count]) =>
    Array.from({ length: count }, (_, index) => `${feature}-acceptance-${index + 1}`),
  );
}

/** The suffix of one part of a split criterion, `-a` or `-b` (X7). */
const splitPartPattern = /^-[a-z]$/;

/**
 * Every documented item and the scenario that proves it, declared once (M2b task 85): F16's ten
 * statuses, F14's five handler actions, F19's query formats, F15's multipart array formats and
 * F13's pagination kinds (protocol task 55's fixture). A missing scenario fails the run naming its
 * item.
 *
 * @remarks
 * The query formats are those protocol task 52 proves by scenario: `indices` and array `brackets`
 * are proved by runtime tests only (X12), so they have no scenario to name here.
 */
const documentedItemScenarios: readonly IDocumentedItemScenario[] = [
  ...['400', '401', '403', '404', '409', '422', '429', '500', '503', '418'].map((status) => ({
    item: `status ${status}`,
    scenarioId: 'f16-acceptance-1',
  })),
  { item: 'handler yield', scenarioId: 'f14-acceptance-1' },
  { item: 'handler done', scenarioId: 'f14-acceptance-1' },
  { item: 'handler error', scenarioId: 'f14-acceptance-2' },
  { item: 'handler break', scenarioId: 'f14-acceptance-3' },
  { item: 'handler continue', scenarioId: 'f14-handler-continue' },
  { item: 'query array comma', scenarioId: 'f19-acceptance-1-a' },
  { item: 'query nested brackets', scenarioId: 'f19-acceptance-1-a' },
  { item: 'query array repeat', scenarioId: 'f19-acceptance-1-b' },
  { item: 'query nested dots', scenarioId: 'f19-acceptance-1-b' },
  { item: 'multipart array repeat', scenarioId: 'f15-acceptance-2' },
  { item: 'multipart array brackets', scenarioId: 'f15-acceptance-3' },
  { item: 'pagination cursor_id', scenarioId: 'f13-acceptance-1' },
  { item: 'pagination cursor', scenarioId: 'f13-acceptance-2' },
  { item: 'pagination cursor_url', scenarioId: 'f13-acceptance-3' },
  { item: 'pagination offset', scenarioId: 'f13-offset' },
  { item: 'pagination page_number', scenarioId: 'f13-page-number' },
  { item: 'pagination fake_page', scenarioId: 'f13-fake-page' },
  { item: 'pagination body placement', scenarioId: 'f13-body-location' },
  { item: 'pagination continue_on_empty_items', scenarioId: 'f13-acceptance-4-b' },
];

describe('M2a conformance: every scenario against the TypeScript target', () => {
  const core: IStainlexCore = createStainlexCore({
    clock: new SystemClock(),
    random: new CryptoRandom(),
    conformanceDirectories: toCacheConformanceDirectories(
      resolveSuiteScratchRoot('m2a-conformance'),
    ),
  });
  let report: IConformanceReport;

  beforeAll(async () => {
    const fullReport = await core.runConformance({
      target: 'typescript',
      scenarioPatterns: null,
      runtime: null,
      isIsolated: false,
      buildVariant: null,
    });
    report = withoutMcpRow(fullReport);
  }, testTimeoutMs);

  afterAll(async () => {
    await core.stop();
  });

  it.each(scenarioIds)(
    '%s',
    (id) => {
      const result = report.results.find((candidate) => candidate.id === id);
      if (result === undefined) {
        throw new Error(`the conformance report has no result for the scenario '${id}'`);
      }
      expect(result.failures).toEqual([]);
    },
    testTimeoutMs,
  );

  it(
    'every listed scenario has a result',
    () => {
      const reportedIds = report.results.map((result) => result.id).sort();
      expect(reportedIds).toEqual(scenarioIds);
    },
    testTimeoutMs,
  );

  it(
    'every M2a acceptance criterion has a passing scenario',
    () => {
      // A split criterion counts once, when its `-a` and `-b` parts (and any later part) all pass (X7).
      const isPassed = (id: string): boolean =>
        report.results.some(
          (result) => result.id === id && coveringScenarioOutcomes.has(result.outcome),
        );
      const missingIds = listM2aAcceptanceIds().flatMap((criterionId) => {
        const partIds = report.results
          .map((result) => result.id)
          .filter(
            (id) =>
              id.startsWith(criterionId) && splitPartPattern.test(id.slice(criterionId.length)),
          );
        if (partIds.length === 0) {
          return isPassed(criterionId) ? [] : [criterionId];
        }
        const requiredIds = [...new Set([`${criterionId}-a`, `${criterionId}-b`, ...partIds])];
        return requiredIds.filter((id) => !isPassed(id));
      });
      expect(missingIds).toEqual([]);
    },
    testTimeoutMs,
  );

  it(
    'every contract row has a passing scenario',
    () => {
      expect(report.uncoveredRows).toEqual([]);
    },
    testTimeoutMs,
  );

  it(
    'every documented item has its scenario',
    () => {
      const passingIds = new Set(
        report.results
          .filter(({ outcome }) => outcome === ScenarioOutcomeKind.pass)
          .map(({ id }) => id),
      );
      const unprovedItems = documentedItemScenarios
        .filter(({ scenarioId }) => !passingIds.has(scenarioId))
        .map(({ item, scenarioId }) => `${item} (${scenarioId})`);
      expect(unprovedItems).toEqual([]);
    },
    testTimeoutMs,
  );

  it(
    'a second run in the same checkout passes',
    async () => {
      const rerun = await core.runConformance({
        target: 'typescript',
        scenarioPatterns: scenarioIds,
        runtime: null,
        isIsolated: false,
        buildVariant: null,
      });
      expect(rerun.results.flatMap((result) => result.failures)).toEqual([]);
      expect(rerun.isFailing).toBe(false);
    },
    testTimeoutMs,
  );
});
