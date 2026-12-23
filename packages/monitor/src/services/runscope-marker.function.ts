import { ImportConversion } from '../enums/import-conversion.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IRunscopeStep } from '../interfaces/i-runscope-step.js';
import type { IUnconvertedSetting } from '../interfaces/i-unconverted-setting.js';
import type { IUnconvertedStep } from '../interfaces/i-unconverted-step.js';

/** An array index among a JSON Pointer's segments. */
const indexSegmentPattern = /^\d+$/;

/**
 * The marker steps of a Runscope step that is not written (M17 design 2 §8.6, appendix §F): one per `manual` item, in
 * the items' order, so every such item has exactly one marker. Each holds the source step's type and `note`, and the
 * item's pointer, reason and action; never the step's values or JSON.
 *
 * @param source - the Runscope step left out.
 * @param items - the findings of that step; only the `manual` ones are marked.
 * @returns the `unconverted` steps to write where the step was; empty when no item is `manual`.
 */
export function toStepMarkers(
  source: IRunscopeStep,
  items: readonly IImportItem[],
): IMonitorStepConfig[] {
  const note = source.note === undefined || source.note === '' ? {} : { note: source.note };
  return items
    .filter((item) => item.conversion === ImportConversion.manual)
    .map((item) => ({
      ...note,
      unconverted: {
        from: ImportSource.runscope,
        stepType: source.step_type,
        sourcePath: item.sourcePath,
        reason: item.reason,
        action: item.action ?? '',
      },
    }));
}

/**
 * The check marker of one `manual` item that is not a step left out (M17 design 2 §8.6): a setting, or a part of a
 * written step.
 *
 * @param item - the `manual` item.
 * @returns the entry for the check's `unconverted:` list; its `field` is the pointer's keys without the array
 *   indexes, such as `environments.verify_ssl` for `/environments/7/verify_ssl`; `/` for the whole document.
 */
export function toSettingMarker(item: IImportItem): IUnconvertedSetting {
  const keys = item.sourcePath
    .split('/')
    .slice(1)
    .filter((segment) => !indexSegmentPattern.test(segment))
    .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
  const field = keys.join('.');
  return {
    from: ImportSource.runscope,
    field: field === '' ? '/' : field,
    sourcePath: item.sourcePath,
    reason: item.reason,
    action: item.action ?? '',
  };
}

/**
 * The markers of some steps, in order, those inside condition blocks included.
 *
 * @param steps - written steps.
 * @returns each `unconverted` step's marker.
 */
export function listStepMarkers(steps: readonly IMonitorStepConfig[]): IUnconvertedStep[] {
  return steps.flatMap((step) => [
    ...(step.unconverted === undefined ? [] : [step.unconverted]),
    ...listStepMarkers(step.steps ?? []),
  ]);
}

/**
 * The key one finding or marker is known by: its pointer and its reason, as the report lists it once.
 *
 * @param marked - a finding or a marker.
 * @returns the key.
 */
export function toMarkerKey(marked: Pick<IUnconvertedStep, 'sourcePath' | 'reason'>): string {
  return `${marked.sourcePath}
${marked.reason}`;
}
