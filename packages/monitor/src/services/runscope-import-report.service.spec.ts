import type { IClock } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportReportContext } from '../interfaces/i-import-report-context.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { RunscopeImportReportService } from './runscope-import-report.service.js';

const clock: IClock = { now: () => new Date('2026-12-11T09:30:00.000Z') };
const service = new RunscopeImportReportService(clock);
const sentinels = new SecretSentinelScanner(1);

const item = (
  conversion: ImportConversion,
  sourcePath: string,
  overrides: Partial<IImportItem> = {},
): IImportItem => ({
  testName: 'checkout',
  stepIndex: 0,
  sourcePath,
  conversion,
  reason: `reason of ${sourcePath}`,
  action: null,
  ...overrides,
});

const context: IImportReportContext = {
  source: 'tests.json',
  version: '1.2.3',
  movedSecrets: [
    { environmentName: 'RUNSCOPE_API_KEY', sourcePath: '/environments/prod/variables/apiKey' },
  ],
  keptValues: [{ name: 'region', sourcePath: '/variables/region' }],
  subtestStubs: [
    {
      uuid: '00000000-0000-4000-8000-0000000000b2',
      bucketKey: 'other1',
      checkName: 'runscope-test-00000000-0000-4000-8000-0000000000b2',
      isImported: false,
    },
  ],
  channelBlock: null,
  markers: [{ path: 'checkout.monitor.yml', line: 12, sourcePath: '/steps/1/step_type' }],
};

describe('RunscopeImportReportService', () => {
  it('lists every coverage-bucket item in the report', () => {
    const items = [
      item(ImportConversion.exact, '/steps/0/method'),
      item(ImportConversion.withChanges, '/steps/0/body'),
      item(ImportConversion.manual, '/steps/1/step_type', { stepIndex: 1, action: 'Rebuild it.' }),
      item(ImportConversion.exact, '/steps/0/auth', { action: 'Confirm the name.' }),
    ];

    const text = service.toMarkdown(items, service.countFidelity(items), context);

    expect(text).toContain(
      '## Converted\n\n- `checkout` step 0: reason of /steps/0/method — `/steps/0/method`',
    );
    expect(text).toContain(
      '## Converted with changes\n\n- `checkout` step 0: reason of /steps/0/body — `/steps/0/body`',
    );
    expect(text).toContain(
      '- `/steps/1/step_type` (`checkout` step 1): reason of /steps/1/step_type Rebuild it.',
    );
    expect(text).toContain(
      '- `/steps/0/auth` (`checkout` step 0): reason of /steps/0/auth Confirm the name.',
    );
    expect(text).toContain('Imported 2026-12-11 by stainlex 1.2.3 from tests.json.');
    expect(text).toContain('## Engine note');
    expect(text).toContain(
      '## Markers written\n\n- `checkout.monitor.yml` line 12: `/steps/1/step_type`\n',
    );
  });

  it('writes the same bytes on two runs', () => {
    const items = [
      item(ImportConversion.withChanges, '/steps/2/body', { stepIndex: 2 }),
      item(ImportConversion.exact, '/steps/0/method'),
    ];
    const reversed = [...items].reverse();

    const first = service.toMarkdown(items, service.countFidelity(items), context);
    const second = service.toMarkdown(reversed, service.countFidelity(reversed), context);

    expect(second).toBe(first);
    expect(first).not.toContain('\r');
    expect(first.indexOf('/steps/0/method')).toBeLessThan(first.indexOf('/steps/2/body'));
  });

  it('counts a step with one manual item as changed', () => {
    const items = [
      item(ImportConversion.exact, '/steps/0/method'),
      item(ImportConversion.exact, '/steps/1/method', { stepIndex: 1 }),
      item(ImportConversion.manual, '/steps/1/url', { stepIndex: 1, action: 'Set the url.' }),
      item(ImportConversion.withChanges, '/steps/2/body', { stepIndex: 2 }),
      item(ImportConversion.exact, '/environments/0', { stepIndex: null }),
    ];

    expect(service.countFidelity(items)).toEqual([
      { test: 'checkout', steps: 3, unchanged: 1, withChanges: 1, manual: 1 },
    ]);
  });

  it('groups the count by test and step', () => {
    const items = [
      item(ImportConversion.exact, '/steps/0/method'),
      item(ImportConversion.withChanges, '/steps/0/body', { testName: 'alpha' }),
    ];

    expect(service.countFidelity(items).map((row) => [row.test, row.unchanged])).toEqual([
      ['alpha', 0],
      ['checkout', 1],
    ]);
  });

  it('lists a shared environment item once', () => {
    const shared = (testName: string): IImportItem =>
      item(ImportConversion.exact, '/environments/shared/baseUrl', { testName, stepIndex: null });
    const items = [shared('alpha'), shared('beta')];

    const text = service.toMarkdown(items, service.countFidelity(items), context);

    expect(
      text.split(String.fromCharCode(10)).filter((line) => line.startsWith('- import settings')),
    ).toHaveLength(1);
  });

  it('names env variables, never values', () => {
    const value = sentinels.values[0] ?? '';
    const items = [
      item(ImportConversion.withChanges, '/steps/0/headers/X-Api-Key', {
        reason: 'A secret-shaped value moved to {{env.RUNSCOPE_API_KEY}}.',
        action: 'Set the environment variable RUNSCOPE_API_KEY where the check runs.',
      }),
    ];

    const text = service.toMarkdown(items, service.countFidelity(items), context);

    expect(text).toContain(
      '## Secrets moved to env\n\n- `RUNSCOPE_API_KEY` at `/environments/prod/variables/apiKey`',
    );
    expect(text).toContain(
      '## Values kept as plain text — review\n\n- `region` at `/variables/region`',
    );
    expect(sentinels.scanTexts([text])).toEqual([]);
    expect(text).not.toContain(value);
  });
});
