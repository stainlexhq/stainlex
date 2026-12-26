import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createConformanceModule } from '../conformance.module.js';
import { findTargetException } from '../constants/target-exception.constant.js';
import { ContractRow } from '../enums/contract-row.enum.js';
import { TargetExceptionKind } from '../enums/target-exception-kind.enum.js';
import { ScenarioInvalidException } from '../exceptions/scenario-invalid.exception.js';
import type { ILoadedScenario } from '../interfaces/i-loaded-scenario.js';
import type { ITargetVariantNames } from '../interfaces/i-target-variant-names.js';

const loaderRoot = fileURLToPath(
  new URL('../../../../test/fixtures/conformance/loader/', import.meta.url),
);
const loaderPath = 'test/fixtures/conformance/loader';
const fixturesRoot = join(loaderRoot, 'fixtures');
const shippedScenariosRoot = fileURLToPath(new URL('../../scenarios/', import.meta.url));
const shippedFixturesRoot = fileURLToPath(new URL('../../fixtures/', import.meta.url));
/**
 * The variants the cases' targets build and run: Go's two surfaces (design §3.0.4), Python's `sync`
 * and `async` replays, TypeScript's one of each.
 */
const variantsByTarget: ReadonlyMap<string, ITargetVariantNames> = new Map([
  ['go', { buildVariants: ['v1', 'v2'], runVariants: ['default'] }],
  ['python', { buildVariants: ['default'], runVariants: ['sync', 'async'] }],
  ['typescript', { buildVariants: ['default'], runVariants: ['default'] }],
]);
const { scenarioLoaderService } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  // This spec runs no driver; a scenario run would reject.
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);

/**
 * Loads one case folder of the loader fixtures as the scenarios root.
 *
 * @param caseName - the folder under `test/fixtures/conformance/loader/`.
 * @returns what the loader returns.
 */
function loadCase(caseName: string): Promise<ILoadedScenario[]> {
  return scenarioLoaderService.loadAll(join(loaderRoot, caseName), fixturesRoot, variantsByTarget);
}

/**
 * Loads a case that must be refused and returns the exception.
 *
 * @param caseName - the folder under `test/fixtures/conformance/loader/`.
 * @returns the `ScenarioInvalidException` the loader threw.
 */
async function loadRefusedCase(caseName: string): Promise<ScenarioInvalidException> {
  const error: unknown = await loadCase(caseName).then(
    () => null,
    (rejection: unknown) => rejection,
  );
  if (!(error instanceof ScenarioInvalidException)) {
    return expect.unreachable(`expected a ScenarioInvalidException, got ${String(error)}`);
  }
  return error;
}

describe('ScenarioLoaderService', () => {
  it('loads harness/a.yml as row harness, id a, sorted by path', async () => {
    const loaded = await loadCase('valid');

    expect(loaded.map((scenario) => scenario.path)).toEqual([
      `${loaderPath}/valid/harness/a.yml`,
      `${loaderPath}/valid/harness/b.yml`,
      `${loaderPath}/valid/retries/c.yml`,
    ]);
    expect(loaded[0]).toMatchObject({ row: ContractRow.harness, id: 'a' });
    expect(loaded[0]?.scenario.calls).toHaveLength(6);
    expect(loaded[2]).toMatchObject({ row: ContractRow.retries, id: 'c' });
  });

  it('a schema error reports retries/bad.yml:4:7 and /calls/0/mode', async () => {
    const error = await loadRefusedCase('schema-error');

    expect(error.message).toMatch(
      new RegExp(`^${loaderPath}/schema-error/retries/bad\\.yml:4:7: /calls/0/mode `),
    );
  });

  it('a YAML syntax error is a ScenarioInvalidException with exit code 2', async () => {
    const error = await loadRefusedCase('syntax-error');

    expect(error.exitCode).toBe(2);
    expect(error.code).toBe('scenarioInvalid');
    expect(error.message).toMatch(
      new RegExp(`^${loaderPath}/syntax-error/harness/broken\\.yml:3:1: Flow sequence`),
    );
  });

  it('a repeated key is refused at its second occurrence', async () => {
    const error = await loadRefusedCase('duplicate-key');

    expect(error.message).toBe(
      `${loaderPath}/duplicate-key/harness/twice.yml:3:1: the key /fixture is repeated`,
    );
  });

  it('a row folder that is not a ContractRow is refused', async () => {
    const error = await loadRefusedCase('bad-row');

    expect(error.message).toMatch(new RegExp(`^${loaderPath}/bad-row/billing/a\\.yml:1:1: `));
    expect(error.message).toContain("'billing' is not a contract row");
  });

  it('a file name that is not a kebab-case id is refused', async () => {
    const error = await loadRefusedCase('bad-id');

    expect(error.message).toContain(`${loaderPath}/bad-id/harness/Not_Kebab.yml:1:1: `);
  });

  it('one id under two rows is refused, naming both paths', async () => {
    const error = await loadRefusedCase('duplicate-id');

    expect(error.message).toBe(
      `${loaderPath}/duplicate-id/retries/same.yml:1:1: the id 'same' is also ${loaderPath}/duplicate-id/harness/same.yml`,
    );
  });

  it('a fixture with no fixtures/<name>/stainless.yml is refused', async () => {
    const error = await loadRefusedCase('missing-fixture');

    expect(error.message).toBe(
      `${loaderPath}/missing-fixture/harness/a.yml:2:1: the fixture 'empty' has no fixtures/empty/stainless.yml`,
    );
  });

  it('mode abortAfterMs without abortAfterMs is refused, and so is concurrency on an await call', async () => {
    const withoutMs = await loadRefusedCase('abort-without-ms');
    const onAwait = await loadRefusedCase('concurrency-on-await');

    expect(withoutMs.message).toContain('/calls/0 must have required property');
    expect(withoutMs.message).toContain('abortAfterMs');
    expect(onAwait.message).toMatch(
      new RegExp(
        `^${loaderPath}/concurrency-on-await/client/a\\.yml:5:\\d+: /calls/0/concurrency `,
      ),
    );
  });

  it('a call with waitMs 1500 loads, and waitMs -1 is refused (harness tasks 10 and 15)', async () => {
    const [loaded] = await loadCase('wait-valid');
    const refused = await loadRefusedCase('wait-negative');

    expect(loaded?.scenario.calls[1]?.waitMs).toBe(1500);
    expect(refused.message).toMatch(
      new RegExp(`^${loaderPath}/wait-negative/authentication/a\\.yml:5:\\d+: /calls/0/waitMs `),
    );
  });

  it('a matcher with two keys is refused', async () => {
    const error = await loadRefusedCase('matcher-two-keys');

    expect(error.message).toContain(':10:18: /expect/requests/0/headers/authorization must NOT');
  });

  it('two calls with one outcome are refused', async () => {
    const error = await loadRefusedCase('two-calls-one-outcome');

    expect(error.message).toBe(
      `${loaderPath}/two-calls-one-outcome/client/a.yml:10:3: /expect/outcomes has 1 entries for 2 calls`,
    );
  });

  it('expect.logs without client.captureLogs is refused, so absent cannot pass vacuously (M2a task 34)', async () => {
    const error = await loadRefusedCase('logs-without-capture');

    expect(error.message).toBe(
      `${loaderPath}/logs-without-capture/escapeHatches/a.yml:10:3: /expect/logs needs client.captureLogs: true`,
    );
  });

  it('a divergence expect.logs without client.captureLogs is refused too (task 34 review finding 4)', async () => {
    const error = await loadRefusedCase('divergence-logs-without-capture');

    expect(error.message).toContain(
      `${loaderPath}/divergence-logs-without-capture/escapeHatches/a.yml:`,
    );
    expect(error.message).toContain(': /divergences/0/expect/logs needs client.captureLogs: true');
  });

  it('sameAs 3 against two expected requests is refused', async () => {
    const error = await loadRefusedCase('same-as-out-of-bounds');

    expect(error.message).toBe(
      `${loaderPath}/same-as-out-of-bounds/idempotency/a.yml:11:37: /expect/requests/1/headers/idempotency-key/sameAs 3 is not below the 2 expected requests`,
    );
  });

  it('a sameAs on a response header past the expected requests is refused', async () => {
    const error = await loadRefusedCase('response-same-as-out-of-bounds');

    expect(error.message).toBe(
      `${loaderPath}/response-same-as-out-of-bounds/client/a.yml:9:57: /expect/outcomes/0/response/headers/request-id/sameAs 1 is not below the 1 expected requests`,
    );
  });

  it('a run of a concurrent call with a response is refused', async () => {
    const error = await loadRefusedCase('run-with-response');

    expect(error.message).toBe(
      `${loaderPath}/run-with-response/client/a.yml:11:27: /expect/outcomes/0/runs/1/response is only for a withResponse or mcpHttpRequest call`,
    );
  });

  it('a .yaml file is refused, not skipped', async () => {
    const error = await loadRefusedCase('wrong-extension');

    expect(error.message).toBe(
      `${loaderPath}/wrong-extension/harness/a.yaml:1:1: a scenario lives at <row>/<id>.yml`,
    );
  });

  it.each([
    ['body-with-raw-body', 4, 89, '/routes/0/responses/0/rawBody is not allowed here'],
    ['bare-action-with-status', 4, 63, '/routes/0/responses/0/status is not allowed here'],
    [
      'delay-headers-without-delay-ms',
      4,
      47,
      "/routes/0/responses/0 must have required property 'delayMs'",
    ],
    ['chunks-without-chunks', 4, 47, "/routes/0/responses/0 must have required property 'chunks'"],
    ['chunks-empty', 4, 78, '/routes/0/responses/0/chunks must NOT have fewer than 1 items'],
    ['break-after-on-await', 5, 51, '/calls/0/breakAfter is not allowed here'],
    ['binary-without-binary', 4, 47, "/routes/0/responses/0 must have required property 'binary'"],
    ['read-bytes-on-await', 5, 51, '/calls/0/readBytes is not allowed here'],
    [
      'file-nested',
      6,
      52,
      '/calls/0/args/meta/doc/$file is only allowed as a top-level args value',
    ],
    [
      'file-name-case-clash',
      7,
      54,
      "/calls/1/args/file/$file/name 'A.bin' is also /calls/0/args/file/$file/name",
    ],
    [
      'binary-hang-at-size',
      4,
      117,
      '/routes/0/responses/0/binary/hangAfterBytes 4096 is not below size 4096',
    ],
    [
      'file-name-reused',
      7,
      54,
      "/calls/1/args/file/$file/name 'a.bin' is also /calls/0/args/file/$file/name",
    ],
    [
      'file-name-with-separator',
      5,
      58,
      String.raw`/calls/0/args/file/$file/name must match pattern "^(?!\.\.?$)[^/\\]+$"`,
    ],
    ['gap-out-of-bounds', 6, 68, '/expect/gaps/0/to 1 is not below the 1 expected requests'],
    ['runs-count-mismatch', 6, 36, '/expect/outcomes/0 needs 3 runs for a concurrent call'],
    ['runs-on-await', 6, 38, '/expect/outcomes/0/runs is only for a concurrent call'],
    [
      'response-on-await',
      6,
      38,
      '/expect/outcomes/0/response is only for a withResponse or mcpHttpRequest call',
    ],
    ['upper-case-header', 6, 58, '/expect/requests/0/headers/X-Id must be lower case'],
    [
      'invalid-pattern',
      6,
      66,
      '/expect/requests/0/headers/x-id/pattern is not a valid regular expression',
    ],
    [
      'error-message-invalid-pattern',
      6,
      72,
      '/expect/outcomes/0/error/message/pattern is not a valid regular expression',
    ],
    ['error-message-same-as', 6, 72, '/expect/outcomes/0/error/message/sameAs is not allowed here'],
  ])('the %s case is refused at %i:%i', async (caseName, line, column, reason) => {
    const error = await loadRefusedCase(caseName);

    expect(error.message).toBe(
      `${loaderPath}/${caseName}/client/a.yml:${line}:${column}: ${reason}`,
    );
  });

  it('a $file without size is refused at load', async () => {
    const error = await loadRefusedCase('file-without-size');

    expect(error.message).toBe(
      `${loaderPath}/file-without-size/client/a.yml:5:49: /calls/0/args/file/$file must have required property 'size'`,
    );
  });

  it('a file argument, a binary route, downloadToFile with readBytes and a multipart expectation load', async () => {
    const [loaded] = await loadCase('files-and-binary');

    expect(loaded?.scenario.calls[0]?.args?.file).toEqual({
      $file: { name: 'report.pdf', type: 'application/pdf', size: 1048576, source: 'stream' },
    });
    expect(loaded?.scenario.routes[1]?.responses[0]?.binary).toEqual({
      size: 4096,
      chunkSize: 1024,
      hangAfterBytes: 2048,
    });
  });

  it('a WebSocket step with two keys is refused', async () => {
    const error = await loadRefusedCase('web-socket-step-two-keys');

    expect(error.message).toBe(
      `${loaderPath}/web-socket-step-two-keys/client/a.yml:4:81: /routes/0/responses/0/webSocket/0 must NOT have more than 1 properties`,
    );
  });

  it.each([
    ['web-socket-session-terminate', 6, 69, '/calls/0/session/0/terminate is not a known key'],
    // The first anyOf branch names the error; the code is refused either way.
    ['web-socket-close-1006', 4, 83, '/routes/0/responses/0/webSocket/0/close must be <= 1003'],
    [
      'web-socket-route-wait-for-reconnecting',
      4,
      83,
      '/routes/0/responses/0/webSocket/0/waitForReconnecting is not a known key',
    ],
    ['session-on-await', 6, 43, '/calls/0/session is not allowed here'],
    ['browser-on-await', 6, 43, '/calls/0/browser is not allowed here'],
    ['session-with-args', 6, 33, '/calls/0/args is not allowed here'],
    [
      'web-socket-on-post',
      4,
      12,
      "/routes/0/method 'POST' must be GET, because /routes/0/responses/0 is a webSocket action",
    ],
  ])('the %s case is refused at %i:%i (extra)', async (caseName, line, column, reason) => {
    const error = await loadRefusedCase(caseName);

    expect(error.message).toBe(
      `${loaderPath}/${caseName}/client/a.yml:${line}:${column}: ${reason}`,
    );
  });

  it.each([
    ['webhook-on-iterate-all', 6, 50, '/calls/0/webhook is not allowed here'],
    ['webhook-with-body', 6, 53, '/calls/0/args/body is not allowed here'],
    ['webhook-with-headers', 6, 53, '/calls/0/args/headers is not allowed here'],
    [
      'webhook-unknown-signature',
      6,
      122,
      '/calls/0/webhook/signatures/0 must be equal to one of the allowed values',
    ],
    ['missing-with-result', 7, 53, '/expect/outcomes/0/result is not allowed here'],
  ])('the %s case is refused at %i:%i (task 66)', async (caseName, line, column, reason) => {
    const error = await loadRefusedCase(caseName);

    expect(error.message).toBe(
      `${loaderPath}/${caseName}/client/a.yml:${line}:${column}: ${reason}`,
    );
  });

  it('an expected missing on a concurrent call loads without runs (task 66 review finding 2)', async () => {
    const [loaded] = await loadCase('missing-on-concurrent');

    expect(loaded?.scenario.expect.outcomes).toEqual([{ missing: true }]);
  });

  it('a webhook signing directive and an expected missing target load (task 66)', async () => {
    const [loaded] = await loadCase('webhook-valid');

    expect(loaded?.scenario.calls[0]?.webhook?.signatures).toEqual(['stale', 'valid', 'wrongKey']);
    expect(loaded?.scenario.expect.outcomes[1]).toEqual({ missing: true });
  });

  it('a WebSocket route, a webSocketSession call and a messages expectation load (extra)', async () => {
    const [loaded] = await loadCase('web-socket-valid');

    expect(loaded?.scenario.routes[0]?.responses[0]?.webSocket).toEqual([
      { receive: 1 },
      { send: { type: 'pong' } },
      { close: 1000 },
    ]);
    expect(loaded?.scenario.calls[0]?.session).toHaveLength(5);
    expect(loaded?.scenario.calls[0]?.session?.[3]).toEqual({ waitForReconnecting: true });
    expect(loaded?.scenario.calls[0]?.browser).toBe(true);
  });

  it('a divergence for ruby with editions [ruby.2025-10-08] loads', async () => {
    const [loaded] = await loadCase('divergence');

    expect(loaded?.scenario.divergences).toEqual([
      {
        target: 'ruby',
        editions: ['ruby.2025-10-08'],
        expect: { requests: [], outcomes: [{ error: { kind: 'client' } }] },
      },
    ]);
  });
});

describe('ScenarioLoaderService target exceptions (M5 task 401)', () => {
  it('a scenario without targetExceptions loads with [], and a fixture writing no edition gives []', async () => {
    const [loaded] = await loadCase('valid');

    expect(loaded?.scenario.targetExceptions).toEqual([]);
    expect(loaded?.fixtureEditions).toEqual([]);
  });

  it('target exceptions, a divergence with routes and timeoutMs, and the fixture editions load', async () => {
    const [refused, notApplicable] = await loadCase('target-exceptions');

    expect(refused?.scenario.targetExceptions).toEqual([
      {
        target: 'go',
        kind: TargetExceptionKind.notWritten,
        owner: 'F23',
        reason: 'v1 SSE',
        buildVariant: 'v1',
      },
    ]);
    expect(refused?.scenario.divergences[0]).toMatchObject({
      timeoutMs: 90_000,
      routes: [{ method: 'GET', path: '/accounts/a' }],
    });
    expect(refused?.fixtureEditions).toEqual([{ target: 'go', edition: 'go.2025-10-08' }]);
    expect(notApplicable?.scenario.targetExceptions[0]?.kind).toBe(
      TargetExceptionKind.notApplicable,
    );
  });

  it('buildVariant exception applies to that variant only', async () => {
    const [refused, notApplicable] = await loadCase('target-exceptions');
    if (refused === undefined || notApplicable === undefined) {
      return expect.unreachable('the case holds two scenarios');
    }

    expect(findTargetException(refused.scenario, 'go', 'v1', 'default')?.kind).toBe(
      TargetExceptionKind.notWritten,
    );
    expect(findTargetException(refused.scenario, 'go', 'v2', 'default')).toBeUndefined();
    expect(findTargetException(refused.scenario, 'go', undefined, 'default')).toBeUndefined();
    expect(findTargetException(refused.scenario, 'python', 'v1', 'default')).toBeUndefined();
    expect(findTargetException(notApplicable.scenario, 'go', 'v2', 'default')?.kind).toBe(
      TargetExceptionKind.notApplicable,
    );
  });

  it('fixture-isolation audit rejects a mixed fixture (per target)', async () => {
    const error = await loadRefusedCase('isolation-mixed');

    expect(error.message).toBe(
      `${loaderPath}/isolation-mixed/client/b.yml:1:1: the fixture 'basic' is notWritten for 'go', so every scenario on it needs an exception for that target, and this one has none`,
    );
  });

  it('a runVariant exception applies to that run variant only', async () => {
    const [loaded] = await loadCase('exception-run-variant');
    const scenario = loaded?.scenario;
    if (scenario === undefined) {
      return expect.unreachable('the case holds one scenario');
    }

    expect(findTargetException(scenario, 'python', 'default', 'sync')?.kind).toBe(
      TargetExceptionKind.notApplicable,
    );
    expect(findTargetException(scenario, 'python', 'default', 'async')).toBeUndefined();
    expect(findTargetException(scenario, 'python', 'default', undefined)).toBeUndefined();
  });

  it('a runVariant exception before a run-variant-less one leaves the other for the remaining run variants', async () => {
    const [loaded] = await loadCase('exception-run-variant-then-variantless');
    const scenario = loaded?.scenario;
    if (scenario === undefined) {
      return expect.unreachable('the case holds one scenario');
    }

    expect(findTargetException(scenario, 'python', 'default', 'sync')?.kind).toBe(
      TargetExceptionKind.notApplicable,
    );
    expect(findTargetException(scenario, 'python', 'default', 'async')?.kind).toBe(
      TargetExceptionKind.notWritten,
    );
  });

  it('a python divergence beside a notApplicable exception for sync only loads: it applies under async', async () => {
    const [loaded] = await loadCase('divergence-run-variant-not-applicable');

    expect(loaded?.scenario.divergences).toHaveLength(1);
  });

  it('fixture-isolation audit rejects a fixture whose other scenario is excepted for one run variant only', async () => {
    const error = await loadRefusedCase('isolation-run-variant');

    expect(error.message).toBe(
      `${loaderPath}/isolation-run-variant/client/b.yml:1:1: the fixture 'basic' is notWritten for 'python', so every scenario on it needs an exception for that target, and this one has none that holds for every run variant`,
    );
  });

  it('an exception for a run variant its target never runs is refused', async () => {
    const error = await loadRefusedCase('exception-unbuilt-run-variant');

    expect(error.message).toContain(
      "/targetExceptions/0/runVariant 'trio' is not a run variant of the python conformance driver (sync, async)",
    );
  });

  it('a notWritten exception naming a run variant is refused: a refused build fails every run variant', async () => {
    const error = await loadRefusedCase('exception-not-written-run-variant');

    expect(error.message).toContain(
      '/targetExceptions/0/runVariant is not allowed on a notWritten exception, which holds for every run variant',
    );
  });

  it('fixture-isolation audit rejects a mixed fixture (per build variant)', async () => {
    const error = await loadRefusedCase('isolation-variant');

    expect(error.message).toBe(
      `${loaderPath}/isolation-variant/client/b.yml:1:1: the fixture 'basic' is notWritten for 'go' under build variant 'v1', so every scenario on it needs an exception for that target, and this one has none`,
    );
  });

  it("a divergence's routes are checked as the scenario's are", async () => {
    const error = await loadRefusedCase('divergence-web-socket-on-post');

    expect(error.message).toContain(
      "/divergences/0/routes/0/method 'POST' must be GET, because /divergences/0/routes/0/responses/0 is a webSocket action",
    );
  });
});

describe('ScenarioLoaderService unselectable target entries (M5 task 401, fix round 1)', () => {
  it.each([
    [
      'divergence-shared-edition',
      "/divergences/1/editions shares an edition with /divergences/0/editions for 'go', so it can never be selected",
    ],
    [
      'divergence-every-edition',
      "/divergences/1/editions shares an edition with /divergences/0/editions for 'go', so it can never be selected",
    ],
    [
      'exception-shared-variant',
      "/targetExceptions/1 holds for 'go' only under build and run variants an earlier exception already holds for (/targetExceptions/0), so it can never apply",
    ],
    [
      'exception-shared-run-variant',
      "/targetExceptions/1 holds for 'python' only under build and run variants an earlier exception already holds for (/targetExceptions/0), so it can never apply",
    ],
    [
      'exception-variantless-overlap',
      "/targetExceptions/1 holds for 'go' only under build and run variants an earlier exception already holds for (/targetExceptions/0), so it can never apply",
    ],
    [
      'exception-every-variant-typescript',
      "/targetExceptions/1 holds for 'typescript' only under build and run variants an earlier exception already holds for (/targetExceptions/0), so it can never apply",
    ],
    [
      'exception-every-variant-go',
      "/targetExceptions/2 holds for 'go' only under build and run variants an earlier exception already holds for (/targetExceptions/0, /targetExceptions/1), so it can never apply",
    ],
    [
      'divergence-not-applicable',
      "/divergences/0 is for 'go', which /targetExceptions/0 never runs, so it can never be selected",
    ],
  ])('%s is refused', async (caseName, reason) => {
    const error = await loadRefusedCase(caseName);

    expect(error.reason).toBe(reason);
    expect(error.position.file).toBe(`${loaderPath}/${caseName}/client/a.yml`);
  });

  it('a variant-less exception after a variant-specific one loads: it holds for every other variant (M5 task 402)', async () => {
    const [loaded] = await loadCase('exception-variantless-after-variant');
    const scenario = loaded?.scenario;

    expect(scenario?.targetExceptions).toHaveLength(2);
    expect(
      scenario === undefined
        ? undefined
        : findTargetException(scenario, 'go', 'v2', 'default')?.kind,
    ).toBe(TargetExceptionKind.notApplicable);
  });

  it('an exception for a build variant its target never builds is refused (M5 task 402)', async () => {
    const error = await loadRefusedCase('exception-unbuilt-variant');

    expect(error.message).toBe(
      `${loaderPath}/exception-unbuilt-variant/client/a.yml:9:65: /targetExceptions/0/buildVariant 'v3' is not a build variant of the go conformance driver (v1, v2)`,
    );
  });

  it('a go divergence beside a notApplicable exception for v1 only loads: it applies under v2 (M5 task 402)', async () => {
    const [loaded] = await loadCase('divergence-variant-not-applicable');

    expect(loaded?.scenario.divergences).toHaveLength(1);
  });

  it('a go v1 notWritten exception beside a go divergence still loads', async () => {
    const [loaded] = await loadCase('target-exceptions');

    expect(loaded?.scenario.divergences).toHaveLength(1);
    expect(loaded?.scenario.targetExceptions[0]).toMatchObject({
      kind: TargetExceptionKind.notWritten,
      buildVariant: 'v1',
    });
  });

  it('the shipped browser-only scenarios are notApplicable for python, go and the cli, and pass the audit', async () => {
    const loaded = await scenarioLoaderService.loadAll(
      shippedScenariosRoot,
      shippedFixturesRoot,
      variantsByTarget,
    );
    const browserOnlyIds = [
      'client/f21-acceptance-6',
      'client/f21-browser-dangerous-allow',
      'streaming/f14-websocket-browser-exchange',
      'streaming/f14-websocket-browser-reconnect',
    ];
    const browserOnly = loaded.filter(({ row, id }) => browserOnlyIds.includes(`${row}/${id}`));

    expect(browserOnly.map(({ row, id }) => `${row}/${id}`).sort()).toEqual(browserOnlyIds);
    for (const { scenario } of browserOnly) {
      expect(scenario.targetExceptions).toEqual([
        {
          target: 'python',
          kind: TargetExceptionKind.notApplicable,
          owner: 'F21',
          reason: 'browser-only',
        },
        {
          target: 'go',
          kind: TargetExceptionKind.notApplicable,
          owner: 'F21',
          reason: 'browser-only',
        },
        {
          target: 'cli',
          kind: TargetExceptionKind.notApplicable,
          owner: 'F21',
          reason: expect.stringContaining('a command-line tool never runs in a browser') as string,
        },
      ]);
    }
  });
});
