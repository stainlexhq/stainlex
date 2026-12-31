import { describe, expect, it } from 'vitest';

import { AssertionSource } from '../enums/assertion-source.enum.js';
import { ComparisonOperator } from '../enums/comparison-operator.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IMonitorAssertionConfig } from '../interfaces/i-monitor-assertion-config.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { IVariableScope } from '../interfaces/i-variable-scope.js';
import { readThreadTimeMs } from '../test-support/thread-time.spec-support.js';
import { AssertionEvaluatorService } from './assertion-evaluator.service.js';

const evaluator = new AssertionEvaluatorService();

const scope: IVariableScope = {
  builtIns: {},
  environmentVariables: {},
  checkVariables: {},
  extracted: { id: '42' },
  environment: {},
};

const redaction: IRedactionSet = { secrets: [] };

/** An exchange with a JSON body. */
function exchangeOf(body: string, headers: Record<string, string> = {}): IMonitorHttpExchange {
  return {
    status: 200,
    headers,
    body: new TextEncoder().encode(body),
    timeMs: 120,
    failure: null,
  };
}

/** The status an assertion on `$.v` of a JSON body ends with. */
function onJson(
  body: string,
  is: ComparisonOperator,
  value?: IMonitorAssertionConfig['value'],
): MonitorStepStatus {
  return evaluator.evaluate(
    { source: AssertionSource.json, path: '$.v', is, value },
    exchangeOf(body),
    scope,
    redaction,
  ).status;
}

const holds = MonitorStepStatus.passed;
const fails = MonitorStepStatus.failed;

/** The status of one assertion with the variable `v` set, on an exchange with a JSON body and headers. */
function withV(
  v: string,
  assertion: IMonitorAssertionConfig,
  body: string,
  headers: Record<string, string> = {},
): MonitorStepStatus {
  return evaluator.evaluate(
    assertion,
    exchangeOf(body, headers),
    { ...scope, extracted: { v } },
    redaction,
  ).status;
}

describe('AssertionEvaluatorService, a number actual and a templated value (fix round 3)', () => {
  it('compares a JSON number to a string value as a number', () => {
    expect(onJson('{"v":42}', ComparisonOperator.equals, '{{id}}')).toBe(holds);
    expect(onJson('{"v":43}', ComparisonOperator.equals, '{{id}}')).toBe(fails);
    expect(onJson('{"v":"42"}', ComparisonOperator.equals, '{{id}}')).toBe(holds);
  });

  it.each([
    [
      'json equals, zip 01234 against "1234"',
      '01234',
      { source: AssertionSource.json, path: '$.z', is: ComparisonOperator.equals, value: '{{v}}' },
      '{"z":"1234"}',
      {},
      fails,
    ],
    [
      'json equals, 20-digit ids one apart',
      '12345678901234567890',
      { source: AssertionSource.json, path: '$.z', is: ComparisonOperator.equals, value: '{{v}}' },
      '{"z":"12345678901234567891"}',
      {},
      fails,
    ],
    [
      'text contains "007" in abc7',
      '007',
      { source: AssertionSource.text, is: ComparisonOperator.contains, value: '{{v}}' },
      'abc7',
      {},
      fails,
    ],
    [
      'json hasKey "1.0"',
      '1.0',
      { source: AssertionSource.json, path: '$', is: ComparisonOperator.hasKey, value: '{{v}}' },
      '{"1.0":1}',
      {},
      holds,
    ],
    [
      'header equals "007"',
      '007',
      {
        source: AssertionSource.header,
        name: 'x-v',
        is: ComparisonOperator.equals,
        value: '{{v}}',
      },
      '{}',
      { 'x-v': '007' },
      holds,
    ],
    [
      'json notEquals "1.0" against "1"',
      '1.0',
      {
        source: AssertionSource.json,
        path: '$.z',
        is: ComparisonOperator.notEquals,
        value: '{{v}}',
      },
      '{"z":"1"}',
      {},
      holds,
    ],
  ])('%s', (...row) => {
    const [, v, assertion, body, headers, expected] = row;
    expect(withV(v, assertion, body, headers)).toBe(expected);
  });
});

describe('AssertionEvaluatorService', () => {
  it('empty on string: holds', () =>
    expect(onJson('{"v":""}', ComparisonOperator.empty)).toBe(holds));
  it('empty on array: holds', () =>
    expect(onJson('{"v":[]}', ComparisonOperator.empty)).toBe(holds));
  it('empty on object: holds', () =>
    expect(onJson('{"v":{}}', ComparisonOperator.empty)).toBe(holds));
  it('empty on null: holds', () =>
    expect(onJson('{"v":null}', ComparisonOperator.empty)).toBe(holds));
  it('empty on missing: holds', () => expect(onJson('{}', ComparisonOperator.empty)).toBe(holds));
  it('empty on number: fails', () =>
    expect(onJson('{"v":0}', ComparisonOperator.empty)).toBe(fails));
  it('notEmpty on string: holds', () =>
    expect(onJson('{"v":"a"}', ComparisonOperator.notEmpty)).toBe(holds));
  it('notEmpty on missing: fails', () =>
    expect(onJson('{}', ComparisonOperator.notEmpty)).toBe(fails));
  it('equals on string: holds', () =>
    expect(onJson('{"v":"a"}', ComparisonOperator.equals, 'a')).toBe(holds));
  it('equals on string: fails', () =>
    expect(onJson('{"v":"a"}', ComparisonOperator.equals, 'b')).toBe(fails));
  it('equals on number: holds', () =>
    expect(onJson('{"v":42}', ComparisonOperator.equals, 42)).toBe(holds));
  it('equals on boolean: holds', () =>
    expect(onJson('{"v":true}', ComparisonOperator.equals, true)).toBe(holds));
  it('equals on null: holds', () =>
    expect(onJson('{"v":null}', ComparisonOperator.equals, null)).toBe(holds));
  it('equals on missing: fails', () =>
    expect(onJson('{}', ComparisonOperator.equals, 'a')).toBe(fails));
  it('compares equals numerically when the value is a number', () => {
    expect(onJson('{"v":"42.0"}', ComparisonOperator.equals, 42)).toBe(holds);
    expect(onJson('{"v":"abc"}', ComparisonOperator.equals, 42)).toBe(fails);
  });
  it('equals on a templated value: holds', () =>
    expect(onJson('{"v":"42"}', ComparisonOperator.equals, '{{id}}')).toBe(holds));
  it('notEquals on string: holds', () =>
    expect(onJson('{"v":"a"}', ComparisonOperator.notEquals, 'b')).toBe(holds));
  it('notEquals on missing: holds', () =>
    expect(onJson('{}', ComparisonOperator.notEquals, 'b')).toBe(holds));
  it('notEquals on number: fails', () =>
    expect(onJson('{"v":1}', ComparisonOperator.notEquals, 1)).toBe(fails));
  it('contains on string: holds', () =>
    expect(onJson('{"v":"abc"}', ComparisonOperator.contains, 'b')).toBe(holds));
  it('contains on string: fails', () =>
    expect(onJson('{"v":"abc"}', ComparisonOperator.contains, 'x')).toBe(fails));
  it('contains on array: holds', () =>
    expect(onJson('{"v":[1,2]}', ComparisonOperator.contains, 2)).toBe(holds));
  it('contains on number: fails', () =>
    expect(onJson('{"v":12}', ComparisonOperator.contains, 1)).toBe(fails));
  it('notContains on string: holds', () =>
    expect(onJson('{"v":"abc"}', ComparisonOperator.notContains, 'x')).toBe(holds));
  it('notContains on array: fails', () =>
    expect(onJson('{"v":[1]}', ComparisonOperator.notContains, 1)).toBe(fails));
  it('notContains on missing: holds', () =>
    expect(onJson('{}', ComparisonOperator.notContains, 1)).toBe(holds));
  it('hasKey on object: holds', () =>
    expect(onJson('{"v":{"k":1}}', ComparisonOperator.hasKey, 'k')).toBe(holds));
  it('hasKey on object: fails', () =>
    expect(onJson('{"v":{"k":1}}', ComparisonOperator.hasKey, 'z')).toBe(fails));
  it('hasKey on array: fails', () =>
    expect(onJson('{"v":[1]}', ComparisonOperator.hasKey, '0')).toBe(fails));
  it('hasValue on object: holds', () =>
    expect(onJson('{"v":{"k":"a"}}', ComparisonOperator.hasValue, 'a')).toBe(holds));
  it('hasValue on array: holds', () =>
    expect(onJson('{"v":[1,2]}', ComparisonOperator.hasValue, 1)).toBe(holds));
  it('hasValue on string: fails', () =>
    expect(onJson('{"v":"a"}', ComparisonOperator.hasValue, 'a')).toBe(fails));
  it('isNull on null: holds', () =>
    expect(onJson('{"v":null}', ComparisonOperator.isNull)).toBe(holds));
  it('isNull on missing: fails', () => expect(onJson('{}', ComparisonOperator.isNull)).toBe(fails));
  it('isNumber on number: holds', () =>
    expect(onJson('{"v":1.5}', ComparisonOperator.isNumber)).toBe(holds));
  it('isNumber on decimal string: holds', () =>
    expect(onJson('{"v":"-1.5"}', ComparisonOperator.isNumber)).toBe(holds));
  it('isNumber on text string: fails', () =>
    expect(onJson('{"v":"x1"}', ComparisonOperator.isNumber)).toBe(fails));
  it.each(['1.', '.5', '+4', '1.5e3', '1E-2', '007'])('isNumber on decimal string %s: holds', (v) =>
    expect(onJson(JSON.stringify({ v }), ComparisonOperator.isNumber)).toBe(holds),
  );
  it.each(['.', '1..2', '1e', 'e3', '--1'])('isNumber on string %s: fails', (v) =>
    expect(onJson(JSON.stringify({ v }), ComparisonOperator.isNumber)).toBe(fails),
  );
  it('isNumber on a long run of digits that is not a number fails in linear time (CodeQL js/polynomial-redos)', () => {
    const body = JSON.stringify({ v: `${'0'.repeat(200_000)}x` });
    const startedAtMs = readThreadTimeMs();
    expect(onJson(body, ComparisonOperator.isNumber)).toBe(fails);
    expect(readThreadTimeMs() - startedAtMs).toBeLessThan(1000);
  });
  it('lessThan on number: holds', () =>
    expect(onJson('{"v":1}', ComparisonOperator.lessThan, 2)).toBe(holds));
  it('lessThan on number: fails', () =>
    expect(onJson('{"v":2}', ComparisonOperator.lessThan, 2)).toBe(fails));
  it('lessThanOrEqual on number: holds', () =>
    expect(onJson('{"v":2}', ComparisonOperator.lessThanOrEqual, 2)).toBe(holds));
  it('greaterThan on number: holds', () =>
    expect(onJson('{"v":3}', ComparisonOperator.greaterThan, 2)).toBe(holds));
  it('greaterThanOrEqual on string number: holds', () =>
    expect(onJson('{"v":"2"}', ComparisonOperator.greaterThanOrEqual, 2)).toBe(holds));
  it('greaterThan on text: fails with not a number', () => {
    const result = evaluator.evaluate(
      { source: AssertionSource.json, path: '$.v', is: ComparisonOperator.greaterThan, value: 1 },
      exchangeOf('{"v":"abc"}'),
      scope,
      redaction,
    );
    expect(result.status).toBe(fails);
    expect(result.actual).toBe('"abc" (not a number)');
  });
  it('treats a missing JSON value as empty', () => {
    const result = evaluator.evaluate(
      { source: AssertionSource.json, path: '$.nope', is: ComparisonOperator.empty },
      exchangeOf('{"a":1}'),
      scope,
      redaction,
    );
    expect(result.status).toBe(holds);
    expect(result.actual).toBe('missing');
  });
  it('treats a body that is not JSON as a missing JSON value', () =>
    expect(onJson('<html>', ComparisonOperator.empty)).toBe(holds));
  it('equals on header: holds, case-insensitively', () => {
    const result = evaluator.evaluate(
      {
        source: AssertionSource.header,
        name: 'content-type',
        is: ComparisonOperator.equals,
        value: 'text/plain',
      },
      exchangeOf('', { 'Content-Type': 'text/plain' }),
      scope,
      redaction,
    );
    expect(result.status).toBe(holds);
  });
  it('equals on header: fails when absent', () => {
    const result = evaluator.evaluate(
      { source: AssertionSource.header, name: 'x-a', is: ComparisonOperator.equals, value: 'a' },
      exchangeOf(''),
      scope,
      redaction,
    );
    expect(result.status).toBe(fails);
  });
  it('contains on header: holds', () => {
    const result = evaluator.evaluate(
      {
        source: AssertionSource.header,
        name: 'x-a',
        is: ComparisonOperator.contains,
        value: 'json',
      },
      exchangeOf('', { 'x-a': 'application/json' }),
      scope,
      redaction,
    );
    expect(result.status).toBe(holds);
  });
  it('equals on status: holds', () => {
    const result = evaluator.evaluate(
      { source: AssertionSource.status, is: ComparisonOperator.equals, value: 200 },
      exchangeOf(''),
      scope,
      redaction,
    );
    expect(result).toEqual({
      description: 'status equals 200',
      status: holds,
      expected: 'equals 200',
      actual: '200',
    });
  });
  it('lessThan on responseTime: holds', () => {
    const result = evaluator.evaluate(
      { source: AssertionSource.responseTime, is: ComparisonOperator.lessThan, value: 500 },
      exchangeOf(''),
      scope,
      redaction,
    );
    expect(result.status).toBe(holds);
  });
  it('equals on responseSize: holds', () => {
    const result = evaluator.evaluate(
      { source: AssertionSource.responseSize, is: ComparisonOperator.equals, value: 2 },
      exchangeOf('{}'),
      scope,
      redaction,
    );
    expect(result.status).toBe(holds);
  });
  it('contains on text: holds', () => {
    const result = evaluator.evaluate(
      { source: AssertionSource.text, is: ComparisonOperator.contains, value: 'needle' },
      exchangeOf('hay needle hay'),
      scope,
      redaction,
    );
    expect(result.status).toBe(holds);
  });
  it('caps expected and actual at 200 characters', () => {
    const long = 'x'.repeat(500);
    const result = evaluator.evaluate(
      { source: AssertionSource.text, is: ComparisonOperator.equals, value: long },
      exchangeOf(long.slice(1)),
      scope,
      redaction,
    );
    expect(result.expected).toHaveLength(200);
    expect(result.actual).toHaveLength(200);
  });

  it('redacts a secret before capping, even when it straddles the 200th character', () => {
    const secret = 'sekrit-token-value';
    const body = `${'a'.repeat(190)}${secret}${'b'.repeat(50)}`;
    const result = evaluator.evaluate(
      { source: AssertionSource.text, is: ComparisonOperator.equals, value: 'x' },
      exchangeOf(body),
      scope,
      { secrets: [{ name: 'TOKEN', value: secret }] },
    );
    expect(result.actual).toHaveLength(200);
    expect(result.actual).not.toContain('sekri');
  });

  it('redacts a secret in expected and description before capping', () => {
    const secret = 'sekrit-token-value';
    const value = `${'a'.repeat(190)}${secret}${'b'.repeat(50)}`;
    const result = evaluator.evaluate(
      { source: AssertionSource.text, is: ComparisonOperator.equals, value },
      exchangeOf('x'),
      scope,
      { secrets: [{ name: 'TOKEN', value: secret }] },
    );
    expect(result.expected).toHaveLength(200);
    expect(result.expected).not.toContain('sekri');
    expect(result.description).not.toContain('sekri');
  });
});
