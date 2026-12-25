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
import { repositoryRoot, testTimeoutMs } from './e2e-support.js';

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
const scenarioCount = 133;

/**
 * The scenarios `stainlex conformance --target cli` fails on both variants, with what each still misses. They
 * stay red there: a CLI could have every one of these, so none is `notApplicable` (M10 task 819). The run
 * must fail exactly these, so a new failure and a repaired one both show here.
 */
const redScenarios: ReadonlyMap<string, string> = new Map([
  ['f10-resource-headers', 'no flag sets a request header'],
  ['f12-acceptance-6', 'no flag sets the number of retries'],
  ['f12-caller-key', 'no flag sets the idempotency key'],
  ['f12-zero-retries', 'no flag sets the number of retries'],
  ['f16-acceptance-1', 'no flag sets the number of retries'],
  ['f16-acceptance-3', 'no flag sets the timeout or the number of retries'],
  ['f16-message-forms', 'an error body that is not JSON is not printed'],
  ['f18-acceptance-2', 'no command sends a request the spec does not describe'],
  ['f18-log-oauth-token-request', '--debug does not show the token request'],
]);

/** What v2 fails besides: v1 has no streaming method, so its fixture is not written there. */
const redStreamingScenarios: ReadonlyMap<string, string> = new Map([
  ['f14-acceptance-4', 'a command that can stream has no way to ask for the whole answer'],
]);

describe.each([
  { variant: 'v1', red: [...redScenarios.keys()], notWrittenCount: 61 },
  {
    variant: 'v2',
    red: [...redScenarios.keys(), ...redStreamingScenarios.keys()],
    notWrittenCount: 46,
  },
])('every scenario against the generated CLI on Go $variant (M10 task 819)', (expected) => {
  let report: IConformanceReport;

  beforeAll(async () => {
    requireGoModuleCache(repositoryRoot);
    for (const [name, value] of Object.entries(planGoSeed(repositoryRoot).offlineEnv)) {
      vi.stubEnv(name, value);
    }
    const core = createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });
    try {
      report = await core.runConformance({
        target: 'cli',
        scenarioPatterns: null,
        runtime: null,
        isIsolated: true,
        buildVariant: expected.variant,
      });
    } finally {
      await core.stop();
    }
  }, conformanceTimeoutMs);

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('passes all but the scenarios known to be red', () => {
    /** The results with one outcome, by scenario id. */
    const listIds = (outcome: ScenarioOutcomeKind): string[] =>
      report.results
        .filter((result) => result.outcome === outcome)
        .map(({ id }) => id.replace(`@${expected.variant}/default`, ''))
        .sort();

    expect(report.results).toHaveLength(scenarioCount);
    expect(listIds(ScenarioOutcomeKind.fail)).toEqual([...expected.red].sort());
    expect(listIds(ScenarioOutcomeKind.notApplicable)).toHaveLength(9);
    // The Go SDK refuses these fixtures, so there is no CLI to run.
    expect(listIds(ScenarioOutcomeKind.notWritten)).toHaveLength(expected.notWrittenCount);
  });
});
