import { describe, expect, it } from 'vitest';

import { runscopeConfirmNameAction } from '../constants/runscope-environment-names.constant.js';
import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IRunscopeStep } from '../interfaces/i-runscope-step.js';
import { stepMapper, stepSite } from './runscope-mapper.spec-support.js';

const request: IRunscopeStep = { step_type: 'request', method: 'GET', url: '{{baseUrl}}/health' };
const map = (step: IRunscopeStep): IMappedValue<IMonitorStepConfig> =>
  stepMapper.mapStep(step, stepSite, new Map());
const conversions = (step: IRunscopeStep): ImportConversion[] =>
  map(step).items.map((item) => item.conversion);

describe('RunscopeStepMapperService, step types (mapping page section 1)', () => {
  it('maps step_type request to a request step as exact', () => {
    const mapped = map(request);
    expect(mapped.value).toEqual({ request: { method: 'GET', url: '{{baseUrl}}/health' } });
    expect(conversions(request).every((conversion) => conversion === ImportConversion.exact)).toBe(
      true,
    );
  });

  it('maps step_type pause to a pause step as exact: the same wait', () => {
    const mapped = map({ step_type: 'pause', duration: 5, note: 'wait' });
    expect(mapped.value).toEqual({ pause: '5s', note: 'wait' });
    expect(conversions({ step_type: 'pause', duration: 5, note: 'wait' })).toEqual([
      ImportConversion.exact,
      ImportConversion.exact,
    ]);
    expect(mapped.items[0]?.reason).toContain('1 to 120');
  });

  it('reports a pause with no duration or one outside 1 to 180 as manual', () => {
    expect(map({ step_type: 'pause' }).value).toBeNull();
    expect(map({ step_type: 'pause', duration: 181 }).items[0]?.conversion).toBe(
      ImportConversion.manual,
    );
    expect(map({ step_type: 'pause', duration: 0 }).value).toBeNull();
  });

  it.each(['ghost', 'ghost-inspector'])(
    'reports step_type %s as manual and writes nothing',
    (stepType) => {
      const mapped = map({ step_type: stepType });
      expect(mapped.value).toBeNull();
      expect(mapped.items).toHaveLength(1);
      expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
      expect(mapped.items[0]?.sourcePath).toBe('/steps/0/step_type');
    },
  );

  it('maps ghost-inspector as a Ghost Inspector step', () => {
    const mapped = map({ step_type: 'ghost-inspector' });
    expect(mapped.items[0]?.reason).toBe('A ghost-inspector step has no equivalent in stainlex.');
  });

  it('reports a subtest with no target test as manual and writes nothing', () => {
    const mapped = map({ step_type: 'subtest' });
    expect(mapped.value).toBeNull();
    expect(mapped.items[0]).toMatchObject({
      sourcePath: '/steps/0/test_uuid',
      conversion: ImportConversion.manual,
    });
  });

  it.each(['mcp', 'websocket', 'curl', 'incoming'])(
    'reports the newer step type %s as manual',
    (stepType) => {
      const mapped = map({ step_type: stepType });
      expect(mapped.value).toBeNull();
      expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
      expect(mapped.items[0]?.reason).toContain(
        `The step type "${stepType}" is a newer Runscope type`,
      );
    },
  );

  it('reports an unrecognised step type with the value found', () => {
    const mapped = map({ step_type: 'loop' });
    expect(mapped.value).toBeNull();
    expect(mapped.items[0]?.reason).toContain('"loop"');
  });

  it('stamps every item with the test name and the step index', () => {
    const items = map({
      ...request,
      assertions: [{ source: 'response_status', comparison: 'equal', value: '200' }],
    }).items;
    expect(items.every((item) => item.testName === 'checkout' && item.stepIndex === 0)).toBe(true);
  });
});

describe('RunscopeStepMapperService, request fields (mapping page section 1)', () => {
  it('maps method and url to request.method and request.url as exact', () => {
    const mapped = map({ step_type: 'request', method: 'post', url: 'https://x.test/a' });
    expect(mapped.value?.request).toEqual({ method: 'POST', url: 'https://x.test/a' });
  });

  it('reports a request without a url or with an unknown method as manual and writes nothing', () => {
    expect(map({ step_type: 'request', method: 'GET' }).value).toBeNull();
    expect(map({ step_type: 'request', method: 'TRACE', url: 'u' }).value).toBeNull();
    expect(conversions({ step_type: 'request', method: 'GET' })).toContain(ImportConversion.manual);
  });

  it('maps headers to request.headers as exact and joins repeated values with changes', () => {
    const single = map({ ...request, headers: { Accept: ['application/json'] } });
    expect(single.value?.request?.headers).toEqual({ Accept: 'application/json' });
    expect(
      single.items.find((item) => item.sourcePath === '/steps/0/headers/Accept')?.conversion,
    ).toBe(ImportConversion.exact);
    const repeated = map({ ...request, headers: { Accept: ['a', 'b'] } });
    expect(repeated.value?.request?.headers).toEqual({ Accept: 'a, b' });
    expect(
      repeated.items.find((item) => item.sourcePath === '/steps/0/headers/Accept')?.conversion,
    ).toBe(ImportConversion.withChanges);
  });

  it('maps a header written as a plain string, as a real export does, as exact', () => {
    const mapped = map({ ...request, headers: { Authorization: '{{auth}}', Accept: ['a'] } });
    expect(mapped.value?.request?.headers).toEqual({ Authorization: '{{auth}}', Accept: 'a' });
    expect(
      mapped.items.find((item) => item.sourcePath === '/steps/0/headers/Authorization')?.conversion,
    ).toBe(ImportConversion.exact);
  });

  it('reads a null multipart_form and null args as absent', () => {
    const mapped = map({ ...request, multipart_form: null, args: null });
    expect(mapped.value).toEqual({ request: { method: 'GET', url: '{{baseUrl}}/health' } });
    expect(mapped.items.every((item) => item.conversion === ImportConversion.exact)).toBe(true);
  });

  it('maps a JSON body to json and a non-JSON body to text', () => {
    const typed = { 'Content-Type': ['application/json'] };
    const json = map({ ...request, method: 'POST', headers: typed, body: '{"a":1}' });
    expect(json.value?.request?.json).toEqual({ a: 1 });
    expect(json.value?.request).not.toHaveProperty('text');
    const jsonItem = json.items.find((item) => item.sourcePath === '/steps/0/body');
    expect(jsonItem?.conversion).toBe(ImportConversion.exact);
    const text = map({ ...request, method: 'POST', body: 'plain words' });
    expect(text.value?.request?.text).toBe('plain words');
    expect(text.value?.request).not.toHaveProperty('json');
    expect(text.items.find((item) => item.sourcePath === '/steps/0/body')?.conversion).toBe(
      ImportConversion.exact,
    );
  });

  it('maps a pretty-printed JSON body with changes, naming the re-serialisation', () => {
    const typed = { 'content-type': ['application/json'] };
    const mapped = map({ ...request, method: 'POST', headers: typed, body: '{ "a": 1.0 }' });
    const item = mapped.items.find((found) => found.sourcePath === '/steps/0/body');
    expect(item?.conversion).toBe(ImportConversion.withChanges);
    expect(item?.reason).toContain('re-serialised');
    expect(item?.reason).not.toContain('content-type');
  });

  it('maps a JSON body with no content type with changes, naming the added header', () => {
    const mapped = map({ ...request, method: 'POST', body: '{"a":1}' });
    const item = mapped.items.find((found) => found.sourcePath === '/steps/0/body');
    expect(item?.conversion).toBe(ImportConversion.withChanges);
    expect(item?.reason).toContain('content-type of application/json is added');
    expect(item?.reason).not.toContain('re-serialised');
  });

  it('maps form to request.form as exact', () => {
    const mapped = map({ ...request, method: 'POST', form: { name: ['fixture'] } });
    expect(mapped.value?.request?.form).toEqual({ name: 'fixture' });
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/form/name')?.conversion).toBe(
      ImportConversion.exact,
    );
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/form/name')?.action).toBe(
      runscopeConfirmNameAction,
    );
  });

  it('maps multipart_form to request.multipart with changes and reports an incomplete part', () => {
    const mapped = map({
      ...request,
      method: 'POST',
      multipart_form: [{ name: 'file', value: 'a.txt' }, { name: 'orphan' }],
    });
    expect(mapped.value?.request?.multipart).toEqual([{ name: 'file', value: 'a.txt' }]);
    expect(
      mapped.items.find((item) => item.sourcePath === '/steps/0/multipart_form/0')?.conversion,
    ).toBe(ImportConversion.withChanges);
    expect(
      mapped.items.find((item) => item.sourcePath === '/steps/0/multipart_form/1')?.conversion,
    ).toBe(ImportConversion.manual);
  });

  it('keeps one body kind and reports the others as manual', () => {
    const mapped = map({ ...request, method: 'POST', body: 'x', form: { a: ['1'] } });
    expect(mapped.value?.request?.text).toBe('x');
    expect(mapped.value?.request).not.toHaveProperty('form');
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/form/a')?.conversion).toBe(
      ImportConversion.manual,
    );
  });

  it('maps args to request.query as exact and reports a repeated argument', () => {
    const mapped = map({ ...request, args: { limit: ['10'], tag: ['a', 'b'] } });
    expect(mapped.value?.request?.query).toEqual({ limit: '10' });
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/args/limit')?.conversion).toBe(
      ImportConversion.exact,
    );
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/args/tag')?.conversion).toBe(
      ImportConversion.manual,
    );
  });

  it('maps Basic auth to an Authorization header reading an env reference', () => {
    const mapped = map({
      ...request,
      auth: { auth_type: 'basic', username: 'u', password: 'hunter2-secret' },
    });
    expect(mapped.value?.request?.headers).toEqual({
      Authorization: 'Basic {{env.RUNSCOPE_CHECKOUT_STEP_0_BASIC_AUTH}}',
    });
    const authItems = mapped.items.filter((entry) => entry.sourcePath === '/steps/0/auth');
    expect(authItems.map((item) => item.conversion)).toEqual([ImportConversion.exact]);
    expect(JSON.stringify(mapped)).not.toContain('hunter2-secret');
  });

  it('reports OAuth 2.0 auth as manual without copying a credential', () => {
    const mapped = map({ ...request, auth: { auth_type: 'oauth2', access_token: 'tok-secret-1' } });
    const item = mapped.items.find((entry) => entry.sourcePath === '/steps/0/auth');
    expect(item?.conversion).toBe(ImportConversion.manual);
    expect(mapped.value?.request?.headers).toBeUndefined();
    expect(JSON.stringify(mapped)).not.toContain('tok-secret-1');
  });

  it('ignores an empty auth object', () => {
    expect(
      map({ ...request, auth: {} }).items.some((item) => item.sourcePath === '/steps/0/auth'),
    ).toBe(false);
  });

  it('maps note to the step note as exact', () => {
    const mapped = map({ ...request, note: 'health check' });
    expect(mapped.value?.note).toBe('health check');
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/note')?.conversion).toBe(
      ImportConversion.exact,
    );
  });

  it('reports fragment and skipped as manual', () => {
    const mapped = map({ ...request, fragment: 'shared', skipped: true });
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/fragment')?.conversion).toBe(
      ImportConversion.manual,
    );
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/skipped')?.conversion).toBe(
      ImportConversion.manual,
    );
    expect(
      map({ ...request, fragment: '', skipped: false }).items.some(
        (item) => item.conversion === ImportConversion.manual,
      ),
    ).toBe(false);
  });

  it('puts mapped assertions and extractions on the step and drops a manual one from the file', () => {
    const mapped = map({
      ...request,
      assertions: [
        { source: 'response_status', comparison: 'equal', value: '200' },
        { source: 'response_xml', comparison: 'equal', value: 'x' },
      ],
      variables: [{ source: 'response_json', property: 'id', name: 'currentId' }],
    });
    expect(mapped.value?.assert).toHaveLength(1);
    expect(mapped.value?.extract).toEqual([{ from: 'json', path: '$.id', as: 'currentId' }]);
    expect(
      mapped.items.find((item) => item.sourcePath === '/steps/0/assertions/1/source')?.conversion,
    ).toBe(ImportConversion.manual);
  });
});

describe('RunscopeStepMapperService, condition steps (M17 design 2 section 8.4)', () => {
  const condition: IRunscopeStep = {
    step_type: 'condition',
    note: 'only for the test user',
    left_value: '{{userId}}',
    comparison: 'equal',
    right_value: '12345',
    steps: [request, { step_type: 'pause', duration: 2 }],
  };

  it('converts a condition with a confirmed comparison as exact', () => {
    const mapped = map(condition);
    expect(mapped.value).toEqual({
      note: 'only for the test user',
      if: { left: '{{userId}}', is: 'equals', right: '12345' },
      steps: [{ request: { method: 'GET', url: '{{baseUrl}}/health' } }, { pause: '2s' }],
    });
    expect(conversions(condition).every((kind) => kind === ImportConversion.exact)).toBe(true);
    expect(mapped.items.map((item) => item.sourcePath)).toContain('/steps/0/steps/1/duration');
  });

  it('says when the comparison name was not yet seen in an export', () => {
    const mapped = map({ ...condition, comparison: 'is_greater_than', right_value: '3' });
    expect(mapped.value?.if).toEqual({ left: '{{userId}}', is: 'greaterThan', right: '3' });
    const item = mapped.items.find((entry) => entry.sourcePath === '/steps/0/comparison');
    expect(item?.conversion).toBe(ImportConversion.withChanges);
    expect(item?.reason).toContain(
      '"is_greater_than" is the documented name, not yet seen in a real Runscope export',
    );
    expect(item?.action).toBe(runscopeConfirmNameAction);
  });

  it('grades equal_number with changes: a condition compares text, not numbers', () => {
    const mapped = map({ ...condition, comparison: 'equal_number', right_value: '5' });
    expect(mapped.value?.if).toEqual({ left: '{{userId}}', is: 'equals', right: '5' });
    const item = mapped.items.find((entry) => entry.sourcePath === '/steps/0/comparison');
    expect(item?.conversion).toBe(ImportConversion.withChanges);
    expect(item?.reason).toContain('compared as text');
  });

  it('reports no exact item for a block that is not written', () => {
    const mapped = map({ ...condition, comparison: 'matches_regex' });
    expect(mapped.value).toBeNull();
    expect(mapped.items.every((item) => item.conversion === ImportConversion.manual)).toBe(true);
  });

  it('drops the right value of an operator that takes none', () => {
    const mapped = map({ ...condition, comparison: 'not_empty' });
    expect(mapped.value?.if).toEqual({ left: '{{userId}}', is: 'notEmpty' });
    expect(
      mapped.items.find((entry) => entry.sourcePath === '/steps/0/right_value')?.conversion,
    ).toBe(ImportConversion.withChanges);
  });

  it.each([
    ['an unknown comparison', { comparison: 'matches_regex' }],
    ['no comparison', { comparison: undefined }],
    ['no left_value', { left_value: undefined }],
    ['no right_value', { right_value: undefined }],
    ['no steps', { steps: undefined }],
  ])('reports %s as manual and writes nothing', (_label, change) => {
    const mapped = map({ ...condition, ...change });
    expect(mapped.value).toBeNull();
    expect(conversions({ ...condition, ...change })).toContain(ImportConversion.manual);
  });

  it('writes a marker where an embedded step that cannot convert was, a condition inside the condition included', () => {
    const mapped = map({
      ...condition,
      steps: [{ step_type: 'curl' }, condition, request],
    });
    expect(mapped.value?.steps?.map((step) => step.unconverted?.sourcePath ?? 'request')).toEqual([
      '/steps/0/steps/0/step_type',
      '/steps/0/steps/1/step_type',
      'request',
    ]);
    expect(mapped.value?.steps?.[1]).toEqual({
      note: 'only for the test user',
      unconverted: {
        from: 'runscope',
        stepType: 'condition',
        sourcePath: '/steps/0/steps/1/step_type',
        reason: 'A condition inside a condition has no equivalent: a block holds no other block.',
        action: 'Flatten the conditions by hand.',
      },
    });
    const manual = mapped.items.filter((item) => item.conversion === ImportConversion.manual);
    expect(manual.map((item) => item.sourcePath)).toEqual([
      '/steps/0/steps/0/step_type',
      '/steps/0/steps/1/step_type',
    ]);
  });

  it('reports the scripts of an embedded step as manual', () => {
    const mapped = map({ ...condition, steps: [{ ...request, scripts: ['log(1)'] }] });
    expect(
      mapped.items.some(
        (item) =>
          item.sourcePath === '/steps/0/steps/0' && item.conversion === ImportConversion.manual,
      ),
    ).toBe(true);
  });
});
