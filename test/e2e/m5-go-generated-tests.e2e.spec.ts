import { appendFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { EnvService, ToolchainService } from '@stainlex/core';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { type IChildProcessOutcome, ToolchainKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createGoModule, goTarget } from '../../packages/targets/go/src/index.js';
import { buildFixtureModel } from '../../packages/targets/go/test/fixture-model.js';
import {
  type IMockServerHandle,
  startPrism,
} from '../../packages/targets/python/test/prism-mock.js';
import { resolveFixtureConfigPath } from '../support/fixture-config-path.mjs';
import { planGoSeed, requireGoModuleCache } from '../../tools/seed-go-modules.mjs';
import { repositoryRoot, resolveSuiteScratchRoot, runTool, testTimeoutMs } from './e2e-support.js';
import type { IGoGeneratedTestsFixture } from './interfaces/i-go-generated-tests-fixture.js';
import type { IGoTestEvent } from './interfaces/i-go-test-event.js';

/**
 * M5b task 466, end to end: the generated Go tests of `client-core` and of `go-object-values` run with `go test ./...` on both
 * surfaces, offline, against stainlex's own Prism through `TEST_API_BASE_URL`, with 0 failures and
 * nothing skipped. Steady, which the generated `scripts/mock` names, is never run.
 *
 * @remarks
 * - **`client-core` is `client-core-static`.** The Go writer refuses `client-core` whole on both
 *   surfaces (its option defaults and server variable are re-owned to phase 3, task 463), so a build
 *   writes no SDK for it. `client-core-static` is the conformance suite's own reduction of it: the same
 *   `openapi.yml`, without those three keys, so Prism serves the very spec the SDK is built from.
 * - **The README examples are added.** `client_test.go` calls the `readme.example_requests.default`
 *   example and `usage_test.go` the `headline` one, as every pinned Go SDK does, and Stainless requires
 *   both slots; the fixture sets neither, so the staging adds both, for methods the fixture already
 *   has. Nothing is added to the spec.
 * - **`go-object-values` sends every shape**: nested objects, lists, enums, maps and dates, whole bodies too,
 *   which Prism validates against the spec.
 * - **Nothing skips.** `SKIP_MOCK_TESTS` is `false`, so a test that cannot reach the mock fails rather
 *   than skips, and the root package's tests must pass by name, exactly.
 * - **The control run** points `TEST_API_BASE_URL` at an address nothing serves and must fail, so the
 *   suite proves the tests reach Prism through it and not a mock on the default port.
 * - The SDK is written through the route the other Go gates use (`createGoModule` and
 *   `GoWriter.write`, as `m5-go-checks` does): `stainlex build` does not route Go yet.
 * - The written SDK passes the hosted-identifier guard (P8).
 */

/** The README examples the staging adds: the client tests and the usage test call these. */
const readmeExamples = `readme:
  example_requests:
    default:
      type: request
      endpoint: get /cards/{card_id}
      params: { card_id: card_1 }
    headline:
      type: request
      endpoint: post /cards
      params: { name: Pinned }
`;

/** The tests of `client_test.go` and `usage_test.go`, which each SDK's root package holds. */
const exampleTests: readonly string[] = [
  'TestContextCancel',
  'TestContextCancelDelay',
  'TestContextDeadline',
  'TestDeleteRetryCountHeader',
  'TestOverwriteRetryCountHeader',
  'TestRetryAfter',
  'TestRetryAfterMs',
  'TestUsage',
  'TestUserAgentHeader',
];

/** The fixtures the suite builds. */
const fixtures: readonly IGoGeneratedTestsFixture[] = [
  {
    name: 'client-core-static',
    directory: join(repositoryRoot, 'packages/conformance/fixtures/client-core-static'),
    modulePath: 'conformance.invalid/acme-go',
    addedConfig: readmeExamples,
    endpointTests: ['TestCardExport', 'TestCardGet', 'TestCardList', 'TestCardNew'],
    controlTest: 'TestCardGet',
  },
  {
    name: 'go-object-values',
    directory: join(repositoryRoot, 'test/fixtures/go-object-values'),
    modulePath: 'example.invalid/bookings-go',
    addedConfig: '',
    endpointTests: [
      'TestBookingAddGuests',
      'TestBookingConfirmWithOptionalParams',
      'TestBookingListWithOptionalParams',
      'TestBookingNewWithOptionalParams',
      'TestBookingReplaceWithOptionalParams',
      'TestSettingNew',
    ],
    controlTest: 'TestBookingAddGuests',
  },
];

/** An address nothing listens on (the discard port), for the control run. */
const unservedBaseUrl = 'http://127.0.0.1:9';

/** The two surfaces, each with the overlay that selects it. */
const surfaces: readonly string[] = ['v1', 'v2'];

const scratchRoot = resolveSuiteScratchRoot('m5-go-generated-tests');
const toolchain = new ToolchainService(new EnvService());
const yamlEditService = new YamlEditService();

/**
 * Reads the events of a `go test -json` run.
 *
 * @param stdout - its standard output.
 * @returns the events, in order.
 */
function readTestEvents(stdout: string): IGoTestEvent[] {
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line): IGoTestEvent => {
      const { Action, Package, Test } = JSON.parse(line) as IGoTestEvent;
      return { Action, Package, Test };
    });
}

describe.each(fixtures)(
  'M5b task 466: the generated Go tests of $name against Prism',
  (fixture) => {
    const suiteRoot = join(scratchRoot, fixture.name);
    const { yamlSourceService } = createSourcePositionsModule();
    const { goWriter } = createGoModule(
      createSdkModelModule(
        createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
        createConfigModule(yamlSourceService),
      ).modelNamingService,
    );
    const sdkDirectories = new Map<string, string>();
    let prism: IMockServerHandle | undefined;

    beforeAll(async () => {
      requireGoModuleCache(repositoryRoot);
      rmSync(suiteRoot, { recursive: true, force: true });
      mkdirSync(suiteRoot, { recursive: true });
      for (const surface of surfaces) {
        const stagedDirectory = join(suiteRoot, `${surface}-source`);
        cpSync(fixture.directory, stagedDirectory, { recursive: true });
        const configPath = resolveFixtureConfigPath(stagedDirectory);
        if (surface === 'v2') {
          writeFileSync(
            configPath,
            yamlEditService.setIn(
              readFileSync(configPath, 'utf8'),
              ['targets', goTarget, 'options', 'enable_v2'],
              true,
            ),
          );
        }
        appendFileSync(configPath, fixture.addedConfig);
        const model = await buildFixtureModel(stagedDirectory, [goTarget]);
        expect(goWriter.inspect(model).shapes).toEqual([]);
        const sdkDirectory = join(suiteRoot, `${surface}-sdk`);
        for (const file of await goWriter.write(model, {
          generatorVersion: '0.0.0-test',
          sdkJson: null,
          dependencyReleases: new Map(),
        })) {
          mkdirSync(dirname(join(sdkDirectory, file.path)), { recursive: true });
          writeFileSync(join(sdkDirectory, file.path), file.content);
        }
        sdkDirectories.set(surface, sdkDirectory);
      }
      prism = await startPrism(join(fixture.directory, 'openapi.yml'));
    }, testTimeoutMs);

    afterAll(async () => {
      await prism?.stop();
      rmSync(suiteRoot, { recursive: true, force: true });
    });

    /** The SDK written for a surface in `beforeAll`. */
    const requireSdkDirectory = (surface: string): string => {
      const directory = sdkDirectories.get(surface);
      if (directory === undefined) {
        throw new Error(`no SDK was written for ${surface}`);
      }
      return directory;
    };

    /** Runs `go test -json` in an SDK, offline, against a base URL. */
    const runGoTest = (
      surface: string,
      baseUrl: string,
      args: readonly string[],
    ): Promise<IChildProcessOutcome> =>
      runTool(
        toolchain.resolve(ToolchainKind.go),
        ['test', '-json', '-count=1', ...args],
        requireSdkDirectory(surface),
        {
          ...planGoSeed(repositoryRoot).offlineEnv,
          TEST_API_BASE_URL: baseUrl,
          SKIP_MOCK_TESTS: 'false',
        },
      );

    it.each(surfaces)(
      '%s: go test ./... passes every generated test against Prism, none failed or skipped',
      async (surface) => {
        const baseUrl = prism?.baseUrl;
        if (baseUrl === undefined) {
          throw new Error('Prism did not start in beforeAll');
        }
        const { exitCode, stdout, stderr } = await runGoTest(surface, baseUrl, ['./...']);
        const events = readTestEvents(stdout);
        const testEvents = events.filter(({ Test }) => Test !== undefined);

        expect(
          testEvents.filter(({ Action }) => Action === 'fail' || Action === 'skip'),
          stdout,
        ).toEqual([]);
        expect(
          testEvents
            .filter(({ Action, Package }) => Action === 'pass' && Package === fixture.modulePath)
            .map(({ Test }) => Test)
            .filter((name) => name !== undefined && !name.includes('/'))
            .sort(),
        ).toEqual([...exampleTests, ...fixture.endpointTests].sort());
        expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: '' });
      },
      testTimeoutMs,
    );

    it.each(surfaces)(
      '%s: the resource tests fail when TEST_API_BASE_URL names an address nothing serves',
      async (surface) => {
        const { exitCode, stdout } = await runGoTest(surface, unservedBaseUrl, [
          '-run',
          `^${fixture.controlTest}$`,
          '.',
        ]);

        expect(exitCode, stdout).not.toBe(0);
        expect(
          readTestEvents(stdout).filter(
            ({ Action, Test }) => Action === 'fail' && Test !== undefined,
          ),
        ).toEqual([{ Action: 'fail', Package: fixture.modulePath, Test: fixture.controlTest }]);
      },
      testTimeoutMs,
    );

    it.each(surfaces)(
      '%s: the written SDK passes the hosted-identifier guard (P8)',
      async (surface) => {
        const { exitCode, stdout } = await runTool(
          process.execPath,
          [
            'tools/check-no-hosted-stainless.mjs',
            '--root',
            requireSdkDirectory(surface),
            '--sdk-output',
          ],
          repositoryRoot,
        );

        expect({ exitCode, stdout }).toEqual({ exitCode: 0, stdout: expect.any(String) as string });
        expect(stdout).not.toMatch(/contains '/u);
      },
    );
  },
);
