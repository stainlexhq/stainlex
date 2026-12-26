import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ContractRow,
  type ILoadedScenario,
  type IScenarioResult,
  ScenarioOutcomeKind,
  TargetExceptionKind,
} from '@stainlex/conformance';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';
import type { IConformanceDriver } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { auditedContractRows } from '../constants/audited-contract-rows.constant.js';
import { ConformanceFixtureBuildException } from '../exceptions/conformance-fixture-build.exception.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import type { IConformanceRunnerParts } from '../interfaces/i-conformance-runner-parts.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { ConformanceRunnerService } from './conformance-runner.service.js';
import {
  createLoadedScenario,
  fakeDriver,
  nodeToolchain,
  passingChildOutcome,
  passingOutcome,
  toPassedResult,
  unfilteredRequest,
  writeFixtureSources,
} from './conformance-runner.spec-support.js';

/** A build the `fake` writer refused: `Unsupported/NotYetWritten` for its target. */
const refusedOutcome: IBuildOutcome = {
  ...passingOutcome,
  isFailing: true,
  failedTargets: ['fake'],
  diagnostics: [
    {
      code: 'Unsupported/NotYetWritten',
      severity: DiagnosticSeverity.error,
      message: 'webhooks are written in a later milestone',
      location: { spec: null, config: null, surface: null },
      target: 'fake',
      fix: null,
    },
  ],
};

/**
 * A scenario holding one exception for the `fake` target.
 *
 * @param id - its id.
 * @param fixture - the fixture it builds.
 * @param kind - the exception's kind.
 * @param row - its contract row; `harness` when not given.
 * @returns the scenario.
 */
function createExceptedScenario(
  id: string,
  fixture: string,
  kind: TargetExceptionKind,
  row: ContractRow = ContractRow.harness,
): ILoadedScenario {
  const loaded = createLoadedScenario(id, fixture, row);
  loaded.scenario.targetExceptions = [
    { target: 'fake', kind, owner: 'F20', reason: 'not written yet' },
  ];
  return loaded;
}

describe('ConformanceRunnerService, per-target exceptions (M5 task 401)', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-conformance-exceptions-'));
  let model: ISdkModel;
  let counter = 0;

  beforeAll(async () => {
    model = await buildAcmeSdkModel();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Parts whose every collaborator passes, over a fresh directory.
   *
   * @param scenarios - what the loader returns.
   * @param overrides - fakes to use instead of the passing defaults.
   * @returns the parts.
   */
  function createParts(
    scenarios: ILoadedScenario[],
    overrides: Partial<IConformanceRunnerParts> = {},
  ): IConformanceRunnerParts {
    counter += 1;
    const fixturesDirectory = join(temporaryRoot, `run-${counter}`, 'fixtures');
    writeFixtureSources(overrides.fixturesDirectory ?? fixturesDirectory, scenarios);
    return {
      buildWithModel: () => Promise.resolve({ outcome: passingOutcome, model }),
      loadScenarios: () => Promise.resolve(scenarios),
      runScenario: (loaded) => Promise.resolve(toPassedResult(loaded)),
      runChildProcess: () => Promise.resolve(passingChildOutcome),
      resolveInstalledPath: (_target, specifier) => join('/installed', specifier),
      toolchain: nodeToolchain,
      drivers: [fakeDriver],
      fixturesDirectory,
      builtFixturesDirectory: join(temporaryRoot, `run-${counter}`, '.fixtures'),
      cpuCount: 8,
      compileTimeoutMs: 1_000,
      prepareCachedEnvironment: () => Promise.resolve(),
      resolveProcessEnvironment: () => ({}),
      ...overrides,
    };
  }

  /** The outcome of each result, in order. */
  function listOutcomes(results: readonly IScenarioResult[]): ScenarioOutcomeKind[] {
    return results.map(({ outcome }) => outcome);
  }

  it('notApplicable is not built', async () => {
    const writeDriverFiles = vi.fn(() => [{ path: 'conformance/src/driver.js', content: '' }]);
    const buildWithModel = vi.fn(() => Promise.resolve({ outcome: passingOutcome, model }));
    const runScenario = vi.fn((loaded: ILoadedScenario) => Promise.resolve(toPassedResult(loaded)));
    const parts = createParts(
      [createExceptedScenario('browser-only', 'browser', TargetExceptionKind.notApplicable)],
      { drivers: [{ ...fakeDriver, files: writeDriverFiles }], buildWithModel, runScenario },
    );

    const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

    expect(listOutcomes(report.results)).toEqual([ScenarioOutcomeKind.notApplicable]);
    expect(writeDriverFiles).not.toHaveBeenCalled();
    expect(buildWithModel).not.toHaveBeenCalled();
    expect(runScenario).not.toHaveBeenCalled();
  });

  it('a fixture mixing notApplicable and notWritten is built, and only the notWritten one is refused', async () => {
    const buildWithModel = vi.fn(() => Promise.resolve({ outcome: refusedOutcome, model }));
    const parts = createParts(
      [
        createExceptedScenario('browser', 'websocket', TargetExceptionKind.notApplicable),
        createExceptedScenario('session', 'websocket', TargetExceptionKind.notWritten),
      ],
      { buildWithModel },
    );

    const report = await new ConformanceRunnerService(parts).run({
      ...unfilteredRequest,
      scenarioPatterns: ['*'],
    });

    expect(buildWithModel).toHaveBeenCalledOnce();
    expect(listOutcomes(report.results)).toEqual([
      ScenarioOutcomeKind.notApplicable,
      ScenarioOutcomeKind.notWritten,
    ]);
    expect(report.isFailing).toBe(false);
  });

  it('a refused build reports notWritten, and its scenarios are not run', async () => {
    const runScenario = vi.fn((loaded: ILoadedScenario) => Promise.resolve(toPassedResult(loaded)));
    const parts = createParts(
      [createExceptedScenario('signed', 'webhooks', TargetExceptionKind.notWritten)],
      { buildWithModel: () => Promise.resolve({ outcome: refusedOutcome, model }), runScenario },
    );

    const report = await new ConformanceRunnerService(parts).run({
      ...unfilteredRequest,
      scenarioPatterns: ['signed'],
    });

    expect(report.results).toEqual([
      {
        id: 'signed',
        fixture: 'webhooks',
        row: ContractRow.harness,
        outcome: ScenarioOutcomeKind.notWritten,
        failures: [],
      },
    ]);
    expect(runScenario).not.toHaveBeenCalled();
    expect(report.isFailing).toBe(false);
  });

  it('a refused build with no notWritten exception still throws ConformanceFixtureBuildException', async () => {
    const parts = createParts([createLoadedScenario('plain', 'webhooks')], {
      buildWithModel: () => Promise.resolve({ outcome: refusedOutcome, model }),
    });

    await expect(new ConformanceRunnerService(parts).run(unfilteredRequest)).rejects.toThrow(
      ConformanceFixtureBuildException,
    );
  });

  it('a refused build that also has another Error throws, so the refusal masks no other fault', async () => {
    const [refusal] = refusedOutcome.diagnostics;
    if (refusal === undefined) {
      return expect.unreachable('the refused outcome holds its refusal');
    }
    const otherError = { ...refusal, code: 'Config/InvalidDuration', target: null };
    const parts = createParts(
      [createExceptedScenario('signed', 'webhooks', TargetExceptionKind.notWritten)],
      {
        buildWithModel: () =>
          Promise.resolve({
            outcome: { ...refusedOutcome, diagnostics: [refusal, otherError] },
            model,
          }),
      },
    );

    await expect(new ConformanceRunnerService(parts).run(unfilteredRequest)).rejects.toThrow(
      ConformanceFixtureBuildException,
    );
  });

  it('exception-now-passes fails the run', async () => {
    const parts = createParts([
      createExceptedScenario('signed', 'webhooks', TargetExceptionKind.notWritten),
    ]);

    const report = await new ConformanceRunnerService(parts).run({
      ...unfilteredRequest,
      scenarioPatterns: ['signed'],
    });

    expect(listOutcomes(report.results)).toEqual([ScenarioOutcomeKind.fail]);
    expect(report.results[0]?.failures).toEqual([
      "Conformance/ExceptionNowPasses: the scenario's fixture builds and the scenario passes for 'fake', so its notWritten exception (owner F20, 'not written yet') is stale; remove it",
    ]);
    expect(report.isFailing).toBe(true);
  });

  it('a notWritten scenario whose build succeeds and fails reports fail without the diagnostic', async () => {
    const failure: IScenarioResult['failures'] = ['wrong status'];
    const parts = createParts(
      [createExceptedScenario('signed', 'webhooks', TargetExceptionKind.notWritten)],
      {
        runScenario: (loaded) =>
          Promise.resolve({
            ...toPassedResult(loaded),
            outcome: ScenarioOutcomeKind.fail,
            failures: failure,
          }),
      },
    );

    const report = await new ConformanceRunnerService(parts).run({
      ...unfilteredRequest,
      scenarioPatterns: ['signed'],
    });

    expect(report.results[0]).toMatchObject({
      outcome: ScenarioOutcomeKind.fail,
      failures: failure,
    });
  });

  it('excepted row is not uncovered', async () => {
    const coveredRows = auditedContractRows.filter((row) => row !== ContractRow.webhooks);
    const parts = createParts(
      [
        ...coveredRows.map((row) => createLoadedScenario(`${row}-1`, 'basic', row)),
        createExceptedScenario(
          'signed',
          'webhooks',
          TargetExceptionKind.notWritten,
          ContractRow.webhooks,
        ),
        createExceptedScenario(
          'unsigned',
          'webhooks',
          TargetExceptionKind.notWritten,
          ContractRow.webhooks,
        ),
      ],
      {
        buildWithModel: (request) =>
          Promise.resolve({
            outcome: request.startDirectory.endsWith(join('webhooks', 'source'))
              ? refusedOutcome
              : passingOutcome,
            model,
          }),
      },
    );

    const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

    expect(report.exceptedRows).toEqual([ContractRow.webhooks]);
    expect(report.uncoveredRows).toEqual([]);
    expect(report.isFailing).toBe(false);
  });

  it('an unfiltered run whose every scenario is excepted has checked nothing, so no row is excused and it fails', async () => {
    const parts = createParts(
      auditedContractRows.map((row) =>
        createExceptedScenario(`${row}-1`, 'basic', TargetExceptionKind.notApplicable, row),
      ),
    );

    const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

    expect(report.exceptedRows).toEqual([]);
    expect(report.uncoveredRows).toEqual(auditedContractRows);
    expect(report.isFailing).toBe(true);
  });

  it('a target that runs one row alone passes while that row does, and fails without its scenarios', async () => {
    const otherRows = auditedContractRows.filter((row) => row !== ContractRow.mcp);
    const others = otherRows.map((row) =>
      createExceptedScenario(`${row}-1`, 'basic', TargetExceptionKind.notApplicable, row),
    );
    const own = createLoadedScenario('mcp-1', 'basic', ContractRow.mcp);

    const covered = await new ConformanceRunnerService(createParts([...others, own])).run(
      unfilteredRequest,
    );
    const missing = await new ConformanceRunnerService(createParts(others)).run(unfilteredRequest);

    expect(covered).toMatchObject({
      uncoveredRows: [],
      exceptedRows: otherRows,
      isFailing: false,
    });
    expect(missing.uncoveredRows).toContain(ContractRow.mcp);
    expect(missing.isFailing).toBe(true);
  });

  it('buildVariant exception applies to that variant only', async () => {
    const runScenario = vi.fn((loaded: ILoadedScenario) => Promise.resolve(toPassedResult(loaded)));
    const v1Only = createExceptedScenario(
      'v1-only',
      'streaming',
      TargetExceptionKind.notApplicable,
    );
    v1Only.scenario.targetExceptions = v1Only.scenario.targetExceptions.map((exception) => ({
      ...exception,
      buildVariant: 'v1',
    }));
    const parts = createParts([v1Only], { runScenario });

    const report = await new ConformanceRunnerService(parts).run({
      ...unfilteredRequest,
      scenarioPatterns: ['v1-only'],
    });

    expect(listOutcomes(report.results)).toEqual([ScenarioOutcomeKind.pass]);
    expect(runScenario).toHaveBeenCalledOnce();
  });

  describe('runVariant exceptions', () => {
    const syncAsyncDriver: IConformanceDriver = { ...fakeDriver, runVariants: ['sync', 'async'] };

    /**
     * A scenario holding one `fake` exception for the sync run variant.
     *
     * @param id - its id.
     * @param fixture - the fixture it builds.
     * @param kind - the exception's kind.
     * @returns the scenario.
     */
    function createSyncExceptedScenario(
      id: string,
      fixture: string,
      kind: TargetExceptionKind,
    ): ILoadedScenario {
      const loaded = createExceptedScenario(id, fixture, kind);
      loaded.scenario.targetExceptions = loaded.scenario.targetExceptions.map((exception) => ({
        ...exception,
        runVariant: 'sync',
      }));
      return loaded;
    }

    it('applies to its run variant and not to the others', async () => {
      const runScenario = vi.fn((loaded: ILoadedScenario) =>
        Promise.resolve(toPassedResult(loaded)),
      );
      const parts = createParts(
        [createSyncExceptedScenario('abort', 'client', TargetExceptionKind.notApplicable)],
        { drivers: [syncAsyncDriver], runScenario },
      );

      const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

      expect(report.results.map(({ id, outcome }) => [id, outcome])).toEqual([
        ['abort@default/sync', ScenarioOutcomeKind.notApplicable],
        ['abort@default/async', ScenarioOutcomeKind.pass],
      ]);
      expect(runScenario).toHaveBeenCalledOnce();
    });

    it('leaves the fixture built while another run variant still runs it', async () => {
      const buildWithModel = vi.fn(() => Promise.resolve({ outcome: passingOutcome, model }));
      const parts = createParts(
        [createSyncExceptedScenario('abort', 'client', TargetExceptionKind.notApplicable)],
        { drivers: [syncAsyncDriver], buildWithModel },
      );

      await new ConformanceRunnerService(parts).run(unfilteredRequest);

      expect(buildWithModel).toHaveBeenCalledOnce();
    });

    it('skips the fixture once every run variant of every scenario on it is notApplicable', async () => {
      const buildWithModel = vi.fn(() => Promise.resolve({ outcome: passingOutcome, model }));
      const bothRunVariants = createSyncExceptedScenario(
        'abort',
        'client',
        TargetExceptionKind.notApplicable,
      );
      bothRunVariants.scenario.targetExceptions.push({
        target: 'fake',
        kind: TargetExceptionKind.notApplicable,
        owner: 'F20',
        reason: 'not written yet',
        runVariant: 'async',
      });
      const parts = createParts([bothRunVariants], { drivers: [syncAsyncDriver], buildWithModel });

      const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

      expect(buildWithModel).not.toHaveBeenCalled();
      expect(listOutcomes(report.results)).toEqual([
        ScenarioOutcomeKind.notApplicable,
        ScenarioOutcomeKind.notApplicable,
      ]);
    });

    it('a refused fixture is notApplicable under the excepted run variant and notWritten under the others', async () => {
      const excepted = createSyncExceptedScenario(
        'abort',
        'webhooks',
        TargetExceptionKind.notApplicable,
      );
      excepted.scenario.targetExceptions.push({
        target: 'fake',
        kind: TargetExceptionKind.notWritten,
        owner: 'F20',
        reason: 'not written yet',
      });
      const parts = createParts([excepted], {
        drivers: [syncAsyncDriver],
        buildWithModel: () => Promise.resolve({ outcome: refusedOutcome, model }),
      });

      const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

      expect(listOutcomes(report.results)).toEqual([
        ScenarioOutcomeKind.notApplicable,
        ScenarioOutcomeKind.notWritten,
      ]);
    });
  });
});
