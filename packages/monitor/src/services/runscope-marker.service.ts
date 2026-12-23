import { isMap, isScalar, LineCounter, parseDocument, type Document } from 'yaml';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IMappedBucket } from '../interfaces/i-mapped-bucket.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import type { IWrittenMarker } from '../interfaces/i-written-marker.js';
import { listStepMarkers, toMarkerKey, toSettingMarker } from './runscope-marker.function.js';

/** The environment index a pointer such as `/environments/7/verify_ssl` starts with. */
const environmentPointerPattern = /^\/environments\/(\d+)(?:\/|$)/;

/**
 * Places the importer's check markers and finds where every marker was written (F48, M17 design 2 §8.6, appendix §F),
 * so every `manual` finding of an import has exactly one marker in exactly one check file.
 *
 * @remarks
 * A step left out is marked where it was by the check assembler (`toStepMarkers`). Every other `manual` finding goes to
 * one check's `unconverted:` list: a finding of a test to its check; one of an environment to the first check, in test
 * order, that runs in it or in an environment that names it as its parent; any other (an unused environment, a
 * schedule file, an unknown key) to the first check. A finding the report lists once (same pointer and reason) gets one
 * marker.
 */
export class RunscopeMarkerService {
  /**
   * Adds the check markers.
   *
   * @param checks - the written checks, in test order, their step markers in place.
   * @param items - every finding of the import.
   * @param bucket - the mapped environments, each with its source.
   * @param environments - the source environments, in the order their pointers number them.
   * @returns the checks, each with an `unconverted:` list when a finding falls to it.
   */
  markChecks(
    checks: readonly IMonitorCheckFile[],
    items: readonly IImportItem[],
    bucket: IMappedBucket,
    environments: readonly IRunscopeEnvironment[],
  ): IMonitorCheckFile[] {
    const environmentOwners = this.assignEnvironmentOwners(checks, bucket, environments);
    const markedPaths = new Map(
      checks.map((check) => [check.name, new Set(listStepMarkers(check.steps).map(toMarkerKey))]),
    );
    const settings = new Map<string, Map<string, IImportItem>>();
    for (const item of items.filter(({ conversion }) => conversion === ImportConversion.manual)) {
      if (markedPaths.get(item.testName)?.has(toMarkerKey(item)) !== true) {
        const owner = this.resolveOwner(item, checks, environmentOwners);
        const owned = settings.get(owner) ?? new Map<string, IImportItem>();
        owned.set(`${item.sourcePath}\n${item.reason}`, item);
        settings.set(owner, owned);
      }
    }
    return checks.map((check) => {
      const owned = [...(settings.get(check.name)?.values() ?? [])];
      return owned.length === 0 ? check : { ...check, unconverted: owned.map(toSettingMarker) };
    });
  }

  /**
   * Finds each marker in the rendered check files.
   *
   * @param files - the planned files; those with no check are skipped.
   * @returns one entry per marker, in file order, then line order.
   */
  locateMarkers(files: readonly IPlannedFile[]): IWrittenMarker[] {
    return files.flatMap(({ path, text, check }) => {
      if (check === null) {
        return [];
      }
      const lineCounter = new LineCounter();
      const document = parseDocument(text, { lineCounter });
      const lineAt = (offset: number): number => lineCounter.linePos(offset).line;
      const settings = (check.unconverted ?? []).map((setting, index) => ({
        path,
        line: lineAt(this.offsetOfNode(document, ['unconverted', index])),
        sourcePath: setting.sourcePath,
      }));
      const steps = this.locateStepMarkers(check.steps, ['steps'], (at, sourcePath) => ({
        path,
        line: lineAt(this.offsetOfKey(document, at, 'unconverted')),
        sourcePath,
      }));
      return [...settings, ...steps].sort((left, right) => left.line - right.line);
    });
  }

  /**
   * Each check's environments, the first check in test order winning: the environment it runs in and its parent.
   *
   * @returns the owning check's name by the environment's index among the source environments.
   */
  private assignEnvironmentOwners(
    checks: readonly IMonitorCheckFile[],
    bucket: IMappedBucket,
    environments: readonly IRunscopeEnvironment[],
  ): Map<number, string> {
    const owners = new Map<number, string>();
    for (const check of checks) {
      const entry = bucket.environments.find(({ mapped }) => mapped.name === check.environment);
      const parentId = entry?.source.parent_environment_id;
      const parent = environments.find(({ id }) => parentId !== undefined && id === parentId);
      for (const source of [entry?.source, parent]) {
        const index = source === undefined ? -1 : environments.indexOf(source);
        if (index >= 0 && !owners.has(index)) {
          owners.set(index, check.name);
        }
      }
    }
    return owners;
  }

  /**
   * The check a finding's marker goes to: its test's check, else the owner of its environment, else the first check.
   *
   * @param item - a `manual` finding.
   * @param checks - the written checks, in test order.
   * @param environmentOwners - each environment's owning check, by its index.
   * @returns the check's name.
   */
  private resolveOwner(
    item: IImportItem,
    checks: readonly IMonitorCheckFile[],
    environmentOwners: ReadonlyMap<number, string>,
  ): string {
    if (checks.some(({ name }) => name === item.testName)) {
      return item.testName;
    }
    const index = environmentPointerPattern.exec(item.sourcePath)?.[1];
    const owner = index === undefined ? undefined : environmentOwners.get(Number(index));
    return owner ?? checks[0]?.name ?? '';
  }

  /**
   * The step markers of some steps, a block's included, in order.
   *
   * @param steps - the steps.
   * @param at - their node path in the document.
   * @param toMarker - builds the entry of the marker step at a node path.
   * @returns one entry per marker step.
   */
  private locateStepMarkers(
    steps: readonly IMonitorStepConfig[],
    at: ReadonlyArray<string | number>,
    toMarker: (stepAt: ReadonlyArray<string | number>, sourcePath: string) => IWrittenMarker,
  ): IWrittenMarker[] {
    return steps.flatMap((step, index) => [
      ...(step.unconverted === undefined
        ? []
        : [toMarker([...at, index], step.unconverted.sourcePath)]),
      ...this.locateStepMarkers(step.steps ?? [], [...at, index, 'steps'], toMarker),
    ]);
  }

  /**
   * The offset the map at `at` starts at, such as an entry of `unconverted:`; `0` when absent.
   *
   * @param document - the parsed check file.
   * @param at - the map's node path.
   * @returns the offset of its first character.
   */
  private offsetOfNode(document: Document, at: ReadonlyArray<string | number>): number {
    const node = document.getIn(at, true);
    return isMap(node) ? (node.range?.[0] ?? 0) : 0;
  }

  /**
   * The offset the key `key` of the map at `at` starts at, such as a step's `unconverted`; `0` when absent.
   *
   * @param document - the parsed check file.
   * @param at - the map's node path.
   * @param key - the key.
   * @returns the offset of the key's first character.
   */
  private offsetOfKey(document: Document, at: ReadonlyArray<string | number>, key: string): number {
    const node = document.getIn(at, true);
    const pair = isMap(node)
      ? node.items.find((entry) => isScalar(entry.key) && entry.key.value === key)
      : undefined;
    return isScalar(pair?.key) ? (pair.key.range?.[0] ?? 0) : 0;
  }
}
