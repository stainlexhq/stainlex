import { describe, expect, it } from 'vitest';

import { AssertionSource } from '../enums/assertion-source.enum.js';
import { ComparisonOperator } from '../enums/comparison-operator.enum.js';
import { ExtractionSource } from '../enums/extraction-source.enum.js';
import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorAssertionConfig } from '../interfaces/i-monitor-assertion-config.js';
import type { IMonitorExtractionConfig } from '../interfaces/i-monitor-extraction-config.js';
import type { IRunscopeAssertion } from '../interfaces/i-runscope-assertion.js';
import { assertionMapper, extractionMapper, stepSite } from './runscope-mapper.spec-support.js';

const map = (assertion: IRunscopeAssertion): IMappedValue<IMonitorAssertionConfig> =>
  assertionMapper.mapAssertion(assertion, stepSite);

describe('RunscopeAssertionMapperService, sources (mapping page section 2)', () => {
  it('maps response_status to status as exact', () => {
    const mapped = map({ source: 'response_status', comparison: 'equal', value: '200' });
    expect(mapped.value).toEqual({
      source: AssertionSource.status,
      is: ComparisonOperator.equals,
      value: 200,
    });
    expect(mapped.items.every((item) => item.conversion === ImportConversion.exact)).toBe(true);
  });

  it('maps response_json deck_id to $.deck_id', () => {
    const mapped = map({
      source: 'response_json',
      comparison: 'equal',
      property: 'deck_id',
      value: 'abc',
    });
    expect(mapped.value).toEqual({
      source: AssertionSource.json,
      path: '$.deck_id',
      is: ComparisonOperator.equals,
      value: 'abc',
    });
    expect(mapped.items.every((item) => item.conversion === ImportConversion.exact)).toBe(true);
  });

  it('maps a property a.b[0] to $.a.b[0] as exact and [0].id to $[0].id', () => {
    const nested = map({ source: 'response_json', comparison: 'is_not_empty', property: 'a.b[0]' });
    const indexed = map({
      source: 'response_json',
      comparison: 'is_not_empty',
      property: '[0].id',
    });
    expect(nested.value?.path).toBe('$.a.b[0]');
    expect(indexed.value?.path).toBe('$[0].id');
    expect(nested.items.every((item) => item.conversion === ImportConversion.exact)).toBe(true);
  });

  it('reports a property outside the JSONPath subset as manual', () => {
    const mapped = map({
      source: 'response_json',
      comparison: 'equal',
      property: 'a[*].b',
      value: 'x',
    });
    expect(mapped.value).toBeNull();
    expect(mapped.items.some((item) => item.conversion === ImportConversion.manual)).toBe(true);
  });

  it('maps response_time to responseTime as exact', () => {
    const mapped = map({
      source: 'response_time',
      comparison: 'is_less_than_or_equal',
      value: 800,
    });
    expect(mapped.value).toEqual({
      source: AssertionSource.responseTime,
      is: ComparisonOperator.lessThanOrEqual,
      value: 800,
    });
  });

  it.each([
    ['response_headers', AssertionSource.header],
    ['response_size', AssertionSource.responseSize],
  ])(
    'maps the source %s by its documented name and says it was not yet seen in an export',
    (name, target) => {
      const mapped = map({ source: name, comparison: 'equal', property: 'x-id', value: '1' });
      expect(mapped.value?.source).toBe(target);
      const flagged = mapped.items.find((item) =>
        item.reason.startsWith(
          `"${name}" is the documented name, not yet seen in a real Runscope export`,
        ),
      );
      expect(flagged?.action).not.toBeNull();
      expect(flagged?.sourcePath).toBe('/steps/0/source');
    },
  );

  it('maps response_text to text as confirmed by a real export, with no action', () => {
    const mapped = map({ source: 'response_text', comparison: 'contains', value: 'ok' });
    expect(mapped.value?.source).toBe(AssertionSource.text);
    expect(mapped.items.every((item) => item.action === null)).toBe(true);
    expect(mapped.items.map((item) => item.reason).join(' ')).not.toContain(
      'not yet seen in a real Runscope export',
    );
  });

  it('reports an XML body source as manual', () => {
    const mapped = map({ source: 'response_xml', comparison: 'equal', value: 'x' });
    expect(mapped.value).toBeNull();
    expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
    expect(mapped.items[0]?.reason).toContain('XML');
  });

  it('reports any other source name with the value found', () => {
    const mapped = map({ source: 'response_cookies', comparison: 'equal', value: 'x' });
    expect(mapped.value).toBeNull();
    expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
    expect(mapped.items[0]?.reason).toContain('response_cookies');
  });

  it('maps a header source with its name and rejects a header source without one', () => {
    expect(
      map({ source: 'response_headers', comparison: 'equal', property: 'etag', value: 'v' }).value
        ?.name,
    ).toBe('etag');
    expect(map({ source: 'response_headers', comparison: 'equal', value: 'v' }).value).toBeNull();
  });
});

describe('RunscopeAssertionMapperService, comparisons (mapping page section 3)', () => {
  it('maps equal_number to equals with a number value', () => {
    const mapped = map({
      source: 'response_json',
      comparison: 'equal_number',
      property: 'n',
      value: '42',
    });
    expect(mapped.value?.is).toBe(ComparisonOperator.equals);
    expect(mapped.value?.value).toBe(42);
  });

  it.each(['is_less_than', 'is_less_than_or_equal', 'is_greater_than', 'is_greater_than_or_equal'])(
    'writes a numeric-looking %s value as a number (fix round 4)',
    (comparison) => {
      const mapped = map({ source: 'response_time', comparison, value: '800' });
      expect(mapped.value?.value).toBe(800);
      const json = map({ source: 'response_json', comparison, property: 'n', value: '1.5' });
      expect(json.value?.value).toBe(1.5);
    },
  );

  it.each(['0x10', '0b1', '1e', 'abc'])(
    'keeps %j of an ordered comparison as written: not a decimal by the runner rule (fix round 5)',
    (value) => {
      expect(
        map({ source: 'response_json', comparison: 'is_less_than', property: 'n', value }).value
          ?.value,
      ).toBe(value);
    },
  );

  it('keeps an equal_number value that is one template, with changes, compared as a number at run time', () => {
    const mapped = map({
      source: 'response_json',
      comparison: 'equal_number',
      property: 'remaining',
      value: '{{numberOfCardsExpected}}',
    });
    expect(mapped.value).toEqual({
      source: AssertionSource.json,
      path: '$.remaining',
      is: ComparisonOperator.equals,
      value: '{{numberOfCardsExpected}}',
    });
    expect(mapped.items.find((item) => item.sourcePath === '/steps/0/value')?.conversion).toBe(
      ImportConversion.withChanges,
    );
  });

  it('reports an equal_number value that is not a number as manual', () => {
    const mapped = map({
      source: 'response_json',
      comparison: 'equal_number',
      property: 'n',
      value: 'abc',
    });
    expect(mapped.value).toBeNull();
    expect(mapped.items.some((item) => item.conversion === ImportConversion.manual)).toBe(true);
  });

  it('reports an unknown comparison name with the value found', () => {
    const mapped = map({ source: 'response_status', comparison: 'matches_regex', value: '2..' });
    expect(mapped.value).toBeNull();
    const [item] = mapped.items.filter((entry) => entry.conversion === ImportConversion.manual);
    expect(item?.reason).toContain('matches_regex');
    expect(item?.sourcePath).toBe('/steps/0/comparison');
    expect(item?.action).not.toBeNull();
  });

  it('keeps the confirmed names free of an assumption', () => {
    const mapped = map({ source: 'response_status', comparison: 'equal', value: '200' });
    expect(mapped.items.every((item) => item.action === null)).toBe(true);
  });

  const operatorTable: Array<[string, ComparisonOperator, boolean]> = [
    ['equal', ComparisonOperator.equals, true],
    ['equal_number', ComparisonOperator.equals, true],
    ['is_less_than_or_equal', ComparisonOperator.lessThanOrEqual, true],
    ['not_equal', ComparisonOperator.notEquals, true],
    ['empty', ComparisonOperator.empty, true],
    ['is_empty', ComparisonOperator.empty, false],
    ['not_empty', ComparisonOperator.notEmpty, true],
    ['is_not_empty', ComparisonOperator.notEmpty, false],
    ['contains', ComparisonOperator.contains, true],
    ['does_not_contain', ComparisonOperator.notContains, false],
    ['has_key', ComparisonOperator.hasKey, false],
    ['has_value', ComparisonOperator.hasValue, true],
    ['is_null', ComparisonOperator.isNull, false],
    ['is_a_number', ComparisonOperator.isNumber, true],
    ['is_less_than', ComparisonOperator.lessThan, true],
    ['is_greater_than', ComparisonOperator.greaterThan, false],
    ['is_greater_than_or_equal', ComparisonOperator.greaterThanOrEqual, false],
  ];

  it.each(operatorTable)('maps %s to %s as exact (confirmed: %s)', (name, operator, confirmed) => {
    const mapped = map({ source: 'response_json', comparison: name, property: 'n', value: '5' });
    expect(mapped.value?.is).toBe(operator);
    const comparisonItem = mapped.items.find((item) => item.sourcePath === '/steps/0/comparison');
    expect(comparisonItem?.conversion).toBe(ImportConversion.exact);
    expect(comparisonItem?.action === null).toBe(confirmed);
    if (!confirmed) {
      expect(comparisonItem?.reason).toContain(
        `"${name}" is the documented name, not yet seen in a real Runscope export`,
      );
    }
  });

  it.each(['empty', 'is_empty', 'not_empty', 'is_not_empty', 'is_null', 'is_a_number'])(
    'writes no value for %s',
    (name) => {
      const mapped = map({ source: 'response_json', comparison: name, property: 'n', value: '' });
      expect(mapped.value).not.toHaveProperty('value');
    },
  );

  it('reads a null value as absent: no value written and nothing dropped', () => {
    const mapped = map({
      source: 'response_json',
      comparison: 'is_a_number',
      property: 'Id',
      value: null,
    });
    expect(mapped.value).toEqual({
      source: AssertionSource.json,
      path: '$.Id',
      is: ComparisonOperator.isNumber,
    });
    expect(mapped.items.some((item) => item.sourcePath === '/steps/0/value')).toBe(false);
    expect(
      map({ source: 'response_json', comparison: 'contains', property: 'n', value: null }).value,
    ).toBeNull();
  });

  it('reports a missing value on a comparison that needs one as manual', () => {
    expect(
      map({ source: 'response_json', comparison: 'contains', property: 'n' }).value,
    ).toBeNull();
  });
});

describe('RunscopeExtractionMapperService (mapping page section 4)', () => {
  const extract = (
    source: string,
    property: string | undefined,
  ): IMappedValue<IMonitorExtractionConfig> =>
    extractionMapper.mapExtraction({ source, property, name: 'myVar' }, stepSite);

  it('maps variables[].source response_json to from json with a JSONPath', () => {
    expect(extract('response_json', 'owner.id').value).toEqual({
      from: ExtractionSource.json,
      path: '$.owner.id',
      as: 'myVar',
    });
  });

  it('maps variables[].name to as', () => {
    expect(extract('response_json', 'x').value?.as).toBe('myVar');
  });

  it.each([null, ''])('leaves out a variable named %j with changes, no action', (name) => {
    const mapped = extractionMapper.mapExtraction(
      { source: 'response_json', property: '', name },
      stepSite,
    );
    expect(mapped.value).toBeNull();
    expect(mapped.items).toHaveLength(1);
    expect(mapped.items[0]).toMatchObject({
      sourcePath: '/steps/0/name',
      conversion: ImportConversion.withChanges,
      action: null,
    });
  });

  it('maps a header extraction by its documented name and says it was not yet seen in an export', () => {
    const mapped = extract('response_headers', 'x-request-id');
    expect(mapped.value).toEqual({
      from: ExtractionSource.header,
      name: 'x-request-id',
      as: 'myVar',
    });
    expect(
      mapped.items.some((item) =>
        item.reason.includes(
          '"response_headers" is the documented name, not yet seen in a real Runscope export',
        ),
      ),
    ).toBe(true);
  });

  it('maps a response_text extraction to from: text, confirmed by a real export', () => {
    const mapped = extract('response_text', undefined);
    expect(mapped.value).toEqual({ from: ExtractionSource.text, as: 'myVar' });
    expect(mapped.items.every((item) => item.action === null)).toBe(true);
  });

  it('maps a status extraction with no path', () => {
    const mapped = extract('response_status', '');
    expect(mapped.value).toEqual({ from: ExtractionSource.status, as: 'myVar' });
    expect(
      mapped.items.some((item) =>
        item.reason.includes(
          '"response_status" is the documented name, not yet seen in a real Runscope export',
        ),
      ),
    ).toBe(true);
  });

  it('reports an unknown extraction source as manual with the value found', () => {
    const mapped = extract('response_xml', undefined);
    expect(mapped.value).toBeNull();
    expect(mapped.items[0]?.reason).toContain('response_xml');
  });
});
