import { wholeTemplatePattern } from '../constants/monitor-literal.constant.js';
import { runscopeConfirmNameAction } from '../constants/runscope-environment-names.constant.js';
import {
  numericAssertionSources,
  runscopeAssertionSources,
  runscopeComparisons,
  runscopeNumberEqualName,
  runscopeXmlSource,
  valuelessOperators,
} from '../constants/runscope-assertion-names.constant.js';
import { AssertionSource } from '../enums/assertion-source.enum.js';
import { ComparisonOperator } from '../enums/comparison-operator.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorAssertionConfig } from '../interfaces/i-monitor-assertion-config.js';
import type { IRunscopeAssertion } from '../interfaces/i-runscope-assertion.js';
import type { IRunscopeNameMapping } from '../interfaces/i-runscope-name-mapping.js';
import { ComparisonService } from './comparison.service.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import type { RunscopePathMapperService } from './runscope-path-mapper.service.js';

/** The `path`, `name` or `value` part of an assertion. */
type AssertionDetail = Pick<IMonitorAssertionConfig, 'path' | 'name' | 'value'>;

/** Maps a Runscope assertion to an `assert` entry (mapping page sections 2 and 3). */
export class RunscopeAssertionMapperService {
  /** The runner's comparisons: the one definition of an ordered operator and of a number (fix round 5). */
  private readonly comparison = new ComparisonService();

  /**
   * @param itemBuilder - builds the items.
   * @param pathMapper - maps the `property`.
   */
  constructor(
    private readonly itemBuilder: ImportItemBuilderService,
    private readonly pathMapper: RunscopePathMapperService,
  ) {}

  /**
   * Maps one assertion. An UNCONFIRMED source or comparison name is matched by its documented name and the item
   * records the assumption; a name the mapping page does not list is `manual` with the name found.
   *
   * @param assertion - the Runscope assertion.
   * @param site - the assertion's site.
   * @returns the assertion, or `null` when an item is `manual`.
   */
  mapAssertion(
    assertion: IRunscopeAssertion,
    site: IImportSite,
  ): IMappedValue<IMonitorAssertionConfig> {
    const source = this.mapSource(assertion.source, site);
    const operator = this.mapComparison(assertion.comparison, site);
    if (source.value === null || operator.value === null) {
      return { value: null, items: [...source.items, ...operator.items] };
    }
    const detail = this.mapDetail(assertion, source.value, operator.value, site);
    const items = [...source.items, ...operator.items, ...detail.items];
    if (this.itemBuilder.hasManual(items) || detail.value === null) {
      return { value: null, items };
    }
    return { value: { source: source.value, ...detail.value, is: operator.value }, items };
  }

  private mapSource(name: string, site: IImportSite): IMappedValue<AssertionSource> {
    const at = this.itemBuilder.child(site, 'source');
    const mapping = runscopeAssertionSources.get(name);
    if (mapping !== undefined) {
      return {
        value: mapping.target,
        items: [this.nameItem(at, mapping, name)],
      };
    }
    const reason =
      name === runscopeXmlSource
        ? 'An XML body source has no stainlex equivalent.'
        : `The assertion source "${name}" is not on the mapping page.`;
    const manual = this.itemBuilder.manual(
      at,
      reason,
      'Assert on the body by hand, for example in a script.',
    );
    return { value: null, items: [manual] };
  }

  private mapComparison(name: string, site: IImportSite): IMappedValue<ComparisonOperator> {
    const at = this.itemBuilder.child(site, 'comparison');
    const mapping = runscopeComparisons.get(name);
    if (mapping === undefined) {
      const manual = this.itemBuilder.manual(
        at,
        `The comparison "${name}" is not on the mapping page.`,
        'Express the check with another operator, or in a script.',
      );
      return { value: null, items: [manual] };
    }
    return {
      value: mapping.target,
      items: [this.nameItem(at, mapping, name)],
    };
  }

  private nameItem<T extends string>(
    at: IImportSite,
    mapping: IRunscopeNameMapping<T>,
    name: string,
  ): IImportItem {
    if (mapping.confirmed) {
      return this.itemBuilder.exact(at, `"${name}" is ${mapping.target}.`);
    }
    return this.itemBuilder.exact(
      at,
      `"${name}" is the documented name, not yet seen in a real Runscope export; matched to ${mapping.target}.`,
      runscopeConfirmNameAction,
    );
  }

  private mapDetail(
    assertion: IRunscopeAssertion,
    source: AssertionSource,
    operator: ComparisonOperator,
    site: IImportSite,
  ): IMappedValue<AssertionDetail> {
    const located = this.mapLocation(assertion, source, site);
    const valued = this.mapValue(assertion, source, operator, site);
    const items = [...located.items, ...valued.items];
    if (located.value === null || valued.value === null) {
      return { value: null, items };
    }
    return { value: { ...located.value, ...valued.value }, items };
  }

  private mapLocation(
    assertion: IRunscopeAssertion,
    source: AssertionSource,
    site: IImportSite,
  ): IMappedValue<AssertionDetail> {
    if (source === AssertionSource.json) {
      const mapped = this.pathMapper.mapJsonPath(assertion.property, site);
      return { value: mapped.value === null ? null : { path: mapped.value }, items: mapped.items };
    }
    if (source === AssertionSource.header) {
      const mapped = this.pathMapper.mapHeaderName(assertion.property, site);
      return { value: mapped.value === null ? null : { name: mapped.value }, items: mapped.items };
    }
    if (assertion.property === undefined || assertion.property === '') {
      return { value: {}, items: [] };
    }
    const ignored = this.itemBuilder.withChanges(
      this.itemBuilder.child(site, 'property'),
      `The property "${assertion.property}" is dropped: a ${source} assertion reads no path or name.`,
    );
    return { value: {}, items: [ignored] };
  }

  private mapValue(
    assertion: IRunscopeAssertion,
    source: AssertionSource,
    operator: ComparisonOperator,
    site: IImportSite,
  ): IMappedValue<AssertionDetail> {
    const at = this.itemBuilder.child(site, 'value');
    const { value } = assertion;
    const isBlank = value === undefined || value === null || value === '';
    if (valuelessOperators.has(operator)) {
      const items = isBlank
        ? []
        : [this.itemBuilder.withChanges(at, `The value is dropped: ${operator} takes no value.`)];
      return { value: {}, items };
    }
    if (isBlank) {
      const manual = this.itemBuilder.manual(
        at,
        `The ${operator} comparison has no value.`,
        'Add the expected value by hand.',
      );
      return { value: null, items: [manual] };
    }
    return this.mapNumericValue(assertion, source, operator, at);
  }

  private mapNumericValue(
    assertion: IRunscopeAssertion,
    source: AssertionSource,
    operator: ComparisonOperator,
    at: IImportSite,
  ): IMappedValue<AssertionDetail> {
    const value = assertion.value ?? '';
    const isNumberEqual = assertion.comparison === runscopeNumberEqualName;
    if (!isNumberEqual && !this.isNumericComparison(source, operator)) {
      return { value: { value }, items: [] };
    }
    const templated = this.keepTemplatedNumber(assertion, at);
    if (templated !== null) {
      return templated;
    }
    const asNumber = this.toFiniteNumber(value);
    if (asNumber === null) {
      return isNumberEqual ? this.reportNotANumber(value, at) : { value: { value }, items: [] };
    }
    const items =
      typeof value === 'number'
        ? []
        : [
            this.itemBuilder.exact(
              at,
              `The value "${value}" is written as the number ${asNumber}.`,
            ),
          ];
    return { value: { value: asNumber }, items };
  }

  /** An `equal_number` value that is one template, kept: the runner compares what it resolves to as a number. */
  private keepTemplatedNumber(
    assertion: IRunscopeAssertion,
    at: IImportSite,
  ): IMappedValue<AssertionDetail> | null {
    const { value } = assertion;
    const isTemplate = typeof value === 'string' && wholeTemplatePattern.test(value);
    if (assertion.comparison !== runscopeNumberEqualName || !isTemplate) {
      return null;
    }
    const reason = `The value ${value} is kept: it is compared as a number when the response holds a JSON number, and as text otherwise (a JSON string "05" does not equal 5), where Runscope's equal_number may compare numbers.`;
    return { value: { value }, items: [this.itemBuilder.withChanges(at, reason)] };
  }

  /**
   * Whether the comparison reads its value as a number, so a numeric-looking string is written as one: an ordered
   * comparison (`is_less_than`, `is_greater_than*`) on any source (fix round 4), or an equality on a numeric source.
   */
  private isNumericComparison(source: AssertionSource, operator: ComparisonOperator): boolean {
    const isEquality =
      operator === ComparisonOperator.equals || operator === ComparisonOperator.notEquals;
    return (
      this.comparison.isOrdering(operator) || (isEquality && numericAssertionSources.has(source))
    );
  }

  /** The value as a number by the runner's rule (`ComparisonService.readNumber`), so `0x10` stays text. */
  private toFiniteNumber(value: string | number): number | null {
    return this.comparison.readNumber(value) ?? null;
  }

  private reportNotANumber(value: string | number, at: IImportSite): IMappedValue<AssertionDetail> {
    const manual = this.itemBuilder.manual(
      at,
      `The ${runscopeNumberEqualName} value "${String(value)}" is not a finite number.`,
      'Correct the expected number by hand.',
    );
    return { value: null, items: [manual] };
  }
}
