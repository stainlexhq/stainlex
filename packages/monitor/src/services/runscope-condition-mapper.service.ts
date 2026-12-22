import {
  runscopeComparisons,
  runscopeNumberEqualName,
  valuelessOperators,
} from '../constants/runscope-assertion-names.constant.js';
import { runscopeConfirmNameAction } from '../constants/runscope-environment-names.constant.js';
import { ImportConversion } from '../enums/import-conversion.enum.js';
import { RunscopeStepType } from '../enums/runscope-step-type.enum.js';
import type { ComparisonOperator } from '../enums/comparison-operator.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorConditionConfig } from '../interfaces/i-monitor-condition-config.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IRunscopeStep } from '../interfaces/i-runscope-step.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import { toStepMarkers } from './runscope-marker.function.js';

/** Maps one embedded step, as `RunscopeStepMapperService.mapStep` does. */
type MapEmbeddedStep = (step: IRunscopeStep, site: IImportSite) => IMappedValue<IMonitorStepConfig>;

/** The number of steps a condition block holds (M17 appendix §A.5). */
const blockStepLimit = { min: 1, max: 100 };

/**
 * Maps a Runscope `condition` step to a condition block (F48, M17 design 2 §8.4).
 *
 * @remarks
 * Field names `left_value`, `comparison`, `right_value` and `steps` are from RS-API (design §1.3); no real export
 * confirms them yet (spike 1240 was not run). `comparison` goes through `runscopeComparisons`, so a name that table
 * does not confirm is reported UNCONFIRMED. `right` is always kept as written: the runner compares a templated
 * string by number when the operator orders numbers, as an assertion does.
 */
export class RunscopeConditionMapperService {
  /** @param itemBuilder - builds the items. */
  constructor(private readonly itemBuilder: ImportItemBuilderService) {}

  /**
   * Maps one condition step and each step embedded in it.
   *
   * @param step - the Runscope step, `step_type: condition`.
   * @param site - the step's site.
   * @param mapEmbedded - maps an embedded step (`RunscopeStepMapperService.mapStep`).
   * @returns the block, or `null` when the condition or its steps cannot be written, with every finding.
   */
  mapCondition(
    step: IRunscopeStep,
    site: IImportSite,
    mapEmbedded: MapEmbeddedStep,
  ): IMappedValue<IMonitorStepConfig> {
    const condition = this.mapIf(step, site);
    const embedded = this.mapEmbeddedSteps(step, site, mapEmbedded);
    const hasNote = step.note !== undefined && step.note !== '';
    const noteItems = hasNote
      ? [
          this.itemBuilder.exact(
            this.itemBuilder.child(site, 'note'),
            'The note is kept as the step note.',
          ),
        ]
      : [];
    const items = this.collectItems(
      [
        this.itemBuilder.exact(
          this.itemBuilder.child(site, 'step_type'),
          'A condition step is a condition block: its steps run only when the comparison holds.',
        ),
        ...condition.items,
        ...embedded.items,
        ...noteItems,
      ],
      condition.value !== null && embedded.value !== null,
    );
    if (condition.value === null || embedded.value === null) {
      return { value: null, items };
    }
    const note = hasNote ? { note: step.note } : {};
    return { value: { ...note, if: condition.value, steps: embedded.value }, items };
  }

  /** A block that is not written has nothing converted, so it reports no `exact` item. */
  private collectItems(items: IImportItem[], isWritten: boolean): IImportItem[] {
    return isWritten ? items : items.filter((item) => item.conversion !== ImportConversion.exact);
  }

  private mapIf(step: IRunscopeStep, site: IImportSite): IMappedValue<IMonitorConditionConfig> {
    const operator = this.mapComparison(
      step.comparison,
      this.itemBuilder.child(site, 'comparison'),
    );
    const leftSite = this.itemBuilder.child(site, 'left_value');
    if (step.left_value === undefined) {
      const manual = this.itemBuilder.manual(
        leftSite,
        'The condition has no left_value.',
        'Add the condition by hand.',
      );
      return { value: null, items: [...operator.items, manual] };
    }
    if (operator.value === null) {
      return { value: null, items: operator.items };
    }
    const right = this.mapRight(step, operator.value, site);
    if (right.value === null) {
      return { value: null, items: [...operator.items, ...right.items] };
    }
    return {
      value: { left: step.left_value, is: operator.value, ...right.value },
      items: [...operator.items, ...right.items],
    };
  }

  private mapComparison(
    name: string | undefined,
    at: IImportSite,
  ): IMappedValue<ComparisonOperator> {
    const mapping = name === undefined ? undefined : runscopeComparisons.get(name);
    if (mapping === undefined) {
      const reason =
        name === undefined
          ? 'The condition has no comparison.'
          : `The comparison "${name}" is not on the mapping page.`;
      const manual = this.itemBuilder.manual(at, reason, 'Add the condition by hand.');
      return { value: null, items: [manual] };
    }
    if (name === runscopeNumberEqualName) {
      const reason = `"${name}" is ${mapping.target}, compared as text: both sides of a condition are text, so "5" does not equal "5.0" or "05", where Runscope's equal_number may compare numbers.`;
      return { value: mapping.target, items: [this.itemBuilder.withChanges(at, reason)] };
    }
    if (mapping.confirmed) {
      return {
        value: mapping.target,
        items: [this.itemBuilder.exact(at, `"${name}" is ${mapping.target}.`)],
      };
    }
    const reason = `"${name}" is UNCONFIRMED (assertion.comparison:${name}); matched to ${mapping.target} by the documented name.`;
    return {
      value: mapping.target,
      items: [this.itemBuilder.withChanges(at, reason, runscopeConfirmNameAction)],
    };
  }

  /** `right` as `{ right }` for an operator that takes one, `{}` for one that takes none. */
  private mapRight(
    step: IRunscopeStep,
    operator: ComparisonOperator,
    site: IImportSite,
  ): IMappedValue<Pick<IMonitorConditionConfig, 'right'>> {
    const at = this.itemBuilder.child(site, 'right_value');
    const { right_value: right } = step;
    const isBlank = right === undefined || right === null;
    if (valuelessOperators.has(operator)) {
      const items = isBlank
        ? []
        : [
            this.itemBuilder.withChanges(
              at,
              `The right_value is dropped: ${operator} takes no value.`,
            ),
          ];
      return { value: {}, items };
    }
    if (isBlank) {
      const manual = this.itemBuilder.manual(
        at,
        `The ${operator} comparison has no right_value.`,
        'Add the condition by hand.',
      );
      return { value: null, items: [manual] };
    }
    return { value: { right }, items: [] };
  }

  /**
   * Each embedded step; one that cannot be written becomes its marker steps in its place (M17 design 2 §8.6). A block
   * holds 1 to 100 steps, markers included, at least one of them convertible, and no other condition.
   */
  private mapEmbeddedSteps(
    step: IRunscopeStep,
    site: IImportSite,
    mapEmbedded: MapEmbeddedStep,
  ): IMappedValue<IMonitorStepConfig[]> {
    const sources = step.steps ?? [];
    const mapped = sources.map((source, index) => ({
      source,
      ...this.mapEmbeddedStep(source, this.itemBuilder.child(site, 'steps', index), mapEmbedded),
    }));
    const items = mapped.flatMap((entry) => entry.items);
    const convertible = mapped.filter((entry) => entry.value !== null).length;
    const steps = mapped.flatMap((entry) =>
      entry.value === null ? toStepMarkers(entry.source, entry.items) : [entry.value],
    );
    const at = this.itemBuilder.child(site, 'steps');
    const count = Math.max(sources.length, steps.length);
    if (count > blockStepLimit.max || convertible < blockStepLimit.min) {
      const reason = `The condition holds ${sources.length} steps, ${convertible} of them convertible; a block holds ${blockStepLimit.min} to ${blockStepLimit.max}.`;
      const manual = this.itemBuilder.manual(at, reason, 'Rebuild the block by hand.');
      return { value: null, items: [...items, manual] };
    }
    return { value: steps, items };
  }

  private mapEmbeddedStep(
    source: IRunscopeStep,
    at: IImportSite,
    mapEmbedded: MapEmbeddedStep,
  ): IMappedValue<IMonitorStepConfig> {
    if (source.step_type === String(RunscopeStepType.condition)) {
      const reason =
        'A condition inside a condition has no equivalent: a block holds no other block.';
      const manual = this.itemBuilder.manual(
        this.itemBuilder.child(at, 'step_type'),
        reason,
        'Flatten the conditions by hand.',
      );
      return { value: null, items: [manual] };
    }
    const mapped = mapEmbedded(source, at);
    return { value: mapped.value, items: [...mapped.items, ...this.reportScripts(source, at)] };
  }

  /** A script on an embedded step is not written: scripts are attached to top-level steps only. */
  private reportScripts(source: IRunscopeStep, at: IImportSite): IImportItem[] {
    const hasScripts = [source.scripts, source.before_scripts].some(
      (scripts) => scripts !== undefined && scripts.length > 0,
    );
    if (!hasScripts) {
      return [];
    }
    const manual = this.itemBuilder.manual(
      at,
      'The scripts of a step inside a condition are not converted.',
      'Add the scripts to the step by hand.',
    );
    return [manual];
  }
}
