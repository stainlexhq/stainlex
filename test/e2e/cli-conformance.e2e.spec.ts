import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import {
  createStainlexCore,
  CryptoRandom,
  EnvService,
  type IConformanceReport,
  ScenarioOutcomeKind,
  SystemClock,
} from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { planGoSeed, requireGoModuleCache } from '../../tools/seed-go-modules.mjs';
import { repositoryRoot, testTimeoutMs, withoutMcpRow } from './e2e-support.js';

/**
 * The CLI end to end (F30; M8 task 728, on the real CLI since M10 task 816): `targets.cli` on the `basic`
 * fixture writes its CLI; the `cli` conformance driver builds it and the Go SDK beside it
 * (`dependencyTargets`, build variant `v2`), runs `harness/harness-smoke-1` through the built binary
 * against the scripted mock server, and passes. Offline: Go reads its modules from the seeded
 * `GOPROXY` (`pnpm seed:go`).
 *
 * @remarks
 * The run is not isolated: the built tree is read afterwards for `go vet` and the files the driver and
 * the writer wrote. It builds under `packages/conformance/.fixtures/cli-v2/`, which git ignores.
 */
describe('the generated CLI passes harness/harness-smoke-1 offline (M8 task 728, M10 task 816)', () => {
  const builtFixture = join(
    repositoryRoot,
    'packages',
    'conformance',
    '.fixtures',
    'cli-v2',
    'basic',
  );
  const goEnvironment = {
    ...new EnvService().resolveProcessEnvironment(),
    ...planGoSeed(repositoryRoot).offlineEnv,
    GOTOOLCHAIN: 'local',
  };

  beforeAll(() => {
    requireGoModuleCache(repositoryRoot);
    rmSync(join(builtFixture, '..'), { recursive: true, force: true });
    // The driver compile inherits stainlex's environment, so the offline module proxy is set there.
    for (const [name, value] of Object.entries(planGoSeed(repositoryRoot).offlineEnv)) {
      vi.stubEnv(name, value);
    }
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it(
    'the driver runs one await scenario through the built CLI, and go vet passes',
    async () => {
      const core = createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });

      const report = await core.runConformance({
        target: 'cli',
        scenarioPatterns: ['harness/harness-smoke-1'],
        runtime: null,
        isIsolated: false,
        buildVariant: 'v2',
      });
      await core.stop();

      expect(
        report.results.map(({ id, outcome, failures }) => ({ id, outcome, failures })),
      ).toEqual([
        { id: 'harness-smoke-1@v2/default', outcome: ScenarioOutcomeKind.pass, failures: [] },
      ]);
      expect(report.isFailing).toBe(false);
      expect(
        JSON.parse(readFileSync(join(builtFixture, 'conformance', 'cli-command-map.json'), 'utf8')),
      ).toMatchObject({
        binaryName: expect.any(String) as string,
        commands: expect.arrayContaining([
          {
            target: 'accounts.retrieve',
            commandPath: ['accounts', 'retrieve'],
            flags: [
              {
                argument: 'account_id',
                flag: '--account-id',
                isInBody: false,
                isWholeBody: false,
                isFile: false,
              },
            ],
            bodyInput: 'flags',
            streamArgument: null,
          },
        ]) as object[],
      });
      // The customer's go.mod holds no local path; only the build-only cli.go.mod replaces the SDK.
      expect(readFileSync(join(builtFixture, 'cli', 'go.mod'), 'utf8')).not.toContain('replace');
      expect(readFileSync(join(builtFixture, 'cli.go.mod'), 'utf8')).toContain('=> ../sdk-go');
      expect(existsSync(join(builtFixture, 'sdk-go', 'go.mod'))).toBe(true);
      expect(execFileSync('gofmt', ['-l', join(builtFixture, 'cli')], { encoding: 'utf8' })).toBe(
        '',
      );
      expect(() =>
        execFileSync('go', ['-C', 'cli', 'vet', '-modfile=../cli.go.mod', './...'], {
          cwd: builtFixture,
          env: goEnvironment,
          encoding: 'utf8',
        }),
      ).not.toThrow();
    },
    testTimeoutMs,
  );
});

/** How long one variant's run may take: about twenty-five fixtures each build a Go SDK, a CLI and a driver. */
const conformanceTimeoutMs = 1_800_000;

/** The shipped scenarios, each with one result per variant. */
const scenarioCount = 142;

/**
 * What each variant does not run: the scenarios with a reason that holds for the CLI (`cliMissingOptions` and
 * the scenario files), and those whose fixture the Go SDK refuses, so there is no CLI to run. v1 has no
 * streaming method, so there `f14-acceptance-4` is one of the second kind.
 */
describe.each([
  { variant: 'v1', notApplicableCount: 16, notWrittenCount: 61 },
  { variant: 'v2', notApplicableCount: 17, notWrittenCount: 46 },
])('every scenario against the generated CLI on Go $variant (M10 task 819)', (expected) => {
  let report: IConformanceReport;

  beforeAll(async () => {
    requireGoModuleCache(repositoryRoot);
    for (const [name, value] of Object.entries(planGoSeed(repositoryRoot).offlineEnv)) {
      vi.stubEnv(name, value);
    }
    const core = createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });
    try {
      const fullReport = await core.runConformance({
        target: 'cli',
        scenarioPatterns: null,
        runtime: null,
        isIsolated: true,
        buildVariant: expected.variant,
      });
      report = withoutMcpRow(fullReport);
    } finally {
      await core.stop();
    }
  }, conformanceTimeoutMs);

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('passes every scenario that runs', () => {
    /** How many results have one outcome. */
    const countOf = (outcome: ScenarioOutcomeKind): number =>
      report.results.filter((result) => result.outcome === outcome).length;

    expect(report.results).toHaveLength(scenarioCount);
    expect(report.results.filter(({ outcome }) => outcome === ScenarioOutcomeKind.fail)).toEqual(
      [],
    );
    expect(report.isFailing).toBe(false);
    expect(countOf(ScenarioOutcomeKind.notApplicable)).toBe(expected.notApplicableCount);
    expect(countOf(ScenarioOutcomeKind.notWritten)).toBe(expected.notWrittenCount);
  });
});
