import { describe, expect, it } from 'vitest';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IRunscopeStep } from '../interfaces/i-runscope-step.js';
import type { IRunscopeSubtestTarget } from '../interfaces/i-runscope-subtest-target.js';
import { stepMapper, stepSite } from './runscope-mapper.spec-support.js';

const importedUuid = '00000000-0000-4000-8000-0000000000a1';
const missingUuid = '00000000-0000-4000-8000-0000000000b2';
const targets: ReadonlyMap<string, IRunscopeSubtestTarget> = new Map([
  [
    importedUuid,
    { uuid: importedUuid, bucketKey: 'bucket1', checkName: 'create-user', isImported: true },
  ],
  [
    missingUuid,
    {
      uuid: missingUuid,
      bucketKey: 'bucket2',
      checkName: `runscope-test-${missingUuid}`,
      isImported: false,
    },
  ],
]);

/** A subtest step as a real export writes it (F48 import hardening, 2026-12-12), hand-written. */
const subtest = (overrides: Partial<IRunscopeStep> = {}): IRunscopeStep => ({
  step_type: 'subtest',
  test_uuid: importedUuid,
  bucket_key: 'bucket1',
  environment_uuid: '',
  use_parent_environment: true,
  trigger_token: null,
  params: [],
  note: '',
  skipped: false,
  assertions: [{ source: 'response_json', property: 'result', comparison: 'equal', value: 'pass' }],
  variables: [{ source: 'response_json', property: 'variables.ownerMail', name: 'ownerMail' }],
  scripts: [],
  before_scripts: [],
  ...overrides,
});

const map = (step: IRunscopeStep): IMappedValue<IMonitorStepConfig> =>
  stepMapper.mapStep(step, stepSite, targets);

describe('RunscopeSubtestMapperService (F48, 2026-12-12)', () => {
  it('maps a subtest of an imported test to use: its check, with changes and no action', () => {
    const mapped = map(subtest());
    expect(mapped.value).toEqual({ use: 'create-user' });
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/test_uuid')).toMatchObject({
      conversion: ImportConversion.withChanges,
      action: null,
    });
    expect(mapped.items.some((item) => item.conversion === ImportConversion.manual)).toBe(false);
  });

  it('maps a subtest of a test not in the import to use: its stub, manual, naming the test to import', () => {
    const mapped = map(subtest({ test_uuid: missingUuid, bucket_key: 'bucket2' }));
    expect(mapped.value).toEqual({ use: `runscope-test-${missingUuid}` });
    const target = mapped.items.find((item) => item.sourcePath === '/steps/0/test_uuid');
    expect(target?.conversion).toBe(ImportConversion.manual);
    expect(target?.action).toContain(missingUuid);
    expect(target?.action).toContain('bucket2');
  });

  it('keeps result equal pass and a same-named variable as exact', () => {
    const items = map(subtest()).items;
    expect(items.find((item) => item.sourcePath === '/steps/0/assertions/0')?.conversion).toBe(
      ImportConversion.exact,
    );
    expect(items.find((item) => item.sourcePath === '/steps/0/variables/0')?.conversion).toBe(
      ImportConversion.exact,
    );
  });

  it('lists a non-empty environment_uuid under use_parent_environment: true, exact, as not checked (fix round 5)', () => {
    const mapped = map(subtest({ use_parent_environment: true, environment_uuid: 'env-9' }));
    const listed = mapped.items.find((item) => item.sourcePath === '/steps/0/environment_uuid');
    expect(listed?.conversion).toBe(ImportConversion.exact);
    expect(listed?.reason).toContain('env-9');
    expect(listed?.reason).toContain('stainlex could not check that reading');
    expect(listed?.action).not.toBeNull();
    expect(mapped.items.some((item) => item.conversion === ImportConversion.manual)).toBe(false);
    expect(
      map(subtest({ environment_uuid: '' })).items.map((item) => item.sourcePath),
    ).not.toContain('/steps/0/environment_uuid');
  });

  it('sets a renamed variable on the use step, so the steps after run unedited', () => {
    const mapped = map(
      subtest({
        variables: [
          { source: 'response_json', property: 'variables.mailFromResult', name: 'ownerMail' },
          { source: 'response_json', property: 'variables.token', name: 'token' },
        ],
        note: 'sign in',
      }),
    );
    expect(mapped.value).toEqual({
      use: 'create-user',
      variables: { ownerMail: '{{mailFromResult}}' },
      note: 'sign in',
    });
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/variables/0')).toMatchObject({
      conversion: ImportConversion.withChanges,
      action: null,
    });
  });

  it('grades manual what would stop the check running unedited, and drops another assertion with changes', () => {
    const mapped = map(
      subtest({
        use_parent_environment: false,
        environment_uuid: 'env-9',
        params: [{ name: 'a', value: '1' }],
        assertions: [{ source: 'response_status', comparison: 'equal_number', value: 200 }],
        variables: [{ source: 'response_status', property: '', name: 'status' }],
        scripts: ['log(1);'],
      }),
    );
    const graded = Object.fromEntries(
      mapped.items.map((item) => [item.sourcePath, item.conversion]),
    );
    expect(graded).toMatchObject({
      '/steps/0/assertions/0': ImportConversion.withChanges,
      '/steps/0/params': ImportConversion.manual,
      '/steps/0/scripts': ImportConversion.manual,
      '/steps/0/use_parent_environment': ImportConversion.manual,
      '/steps/0/variables/0': ImportConversion.manual,
    });
  });
});
