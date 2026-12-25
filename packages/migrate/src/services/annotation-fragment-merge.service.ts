import { isDeepStrictEqual } from 'node:util';

import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IPointerPositionIndex, SpecPointerService } from '@stainlex/openapi';

import {
  appendedListKeys,
  paginationKey,
} from '../constants/annotation-config-targets.constant.js';
import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { IAnnotationMergeState } from '../interfaces/i-annotation-merge-state.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { IPaginationSchemeDedupContext } from '../interfaces/i-pagination-scheme-dedup-context.js';
import type { IPlacedFragment } from '../interfaces/i-placed-fragment.js';

/** The key a pagination scheme is named by, and the method key that refers to a scheme by name (F13). */
const schemeNameKey = 'name';
const paginatedKey = 'paginated';

/**
 * Joins the fragments the annotation rules produced into the planned config's fragments (M19
 * design §4.2), for `SpecAnnotationConversionService`.
 *
 * @remarks
 * - **Pagination schemes are deduplicated by shape.** Each `pagination` fragment proposes one
 *   scheme; a scheme equal to an earlier one in everything but its name is dropped, and a method
 *   whose `paginated` names it is pointed at the earlier name. A scheme reusing an earlier name with
 *   another shape is `Import/PartialMapping`, and the earlier one is kept. The schemes become one
 *   `pagination` list, where the first one was proposed.
 * - **Appended lists are joined.** Each `unspecified_endpoints` fragment proposes items; they become
 *   one list, each item once, after the other fragments.
 * - **Conflicts keep the first fragment.** A fragment at the same key as an earlier one, or above or
 *   below it, is dropped: silently when it is the same key with an equal value, else as
 *   `Import/PartialMapping` naming the key and both annotated nodes, so nothing is lost unseen (P1).
 * - Order is the walk's, so the same spec and rules always give the same fragments (P3).
 */
export class AnnotationFragmentMergeService {
  /**
   * @param specPointerService - locates an annotated node in the spec for a finding.
   */
  public constructor(private readonly specPointerService: SpecPointerService) {}

  /**
   * Joins the fragments.
   *
   * @param placed - every fragment, with the node it came from, in walk order.
   * @param positions - where each spec node sits.
   * @param collector - receives one `Import/PartialMapping` per fragment dropped as a conflict.
   * @returns the fragments to lay over the guess, in walk order.
   */
  public merge(
    placed: readonly IPlacedFragment[],
    positions: IPointerPositionIndex,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const state: IAnnotationMergeState = {
      schemes: [],
      schemeRenames: new Map(),
      schemeIndex: null,
      appendedLists: new Map(),
    };
    const kept: IPlacedFragment[] = [];
    for (const entry of placed) {
      const { keyPath, value } = entry.fragment;
      if (keyPath.length === 1 && keyPath[0] === paginationKey && isJsonObject(value)) {
        state.schemeIndex ??= kept.length;
        this.addScheme(value, entry, { ...state, positions, collector });
      } else if (!this.appendToList(entry.fragment, state.appendedLists)) {
        this.keepUnlessConflicting(entry, kept, positions, collector);
      }
    }
    return this.assemble(kept, state);
  }

  /** The kept fragments, then the pagination list where its first scheme was proposed, then the appended lists. */
  private assemble(
    kept: readonly IPlacedFragment[],
    state: IAnnotationMergeState,
  ): readonly IConfigFragment[] {
    const fragments = kept.map(({ fragment }) => this.renameScheme(fragment, state.schemeRenames));
    if (state.schemeIndex !== null) {
      fragments.splice(state.schemeIndex, 0, { keyPath: [paginationKey], value: state.schemes });
    }
    for (const [listKey, items] of state.appendedLists) {
      fragments.push({ keyPath: listKey.split('.'), value: items });
    }
    return fragments;
  }

  /** Adds an appended-list fragment's items, each once; `false` for any other fragment. */
  private appendToList(fragment: IConfigFragment, lists: Map<string, JsonValue[]>): boolean {
    const listKey = fragment.keyPath.join('.');
    const { value } = fragment;
    if (!appendedListKeys.includes(listKey) || !isJsonArray(value)) {
      return false;
    }
    const items = lists.get(listKey) ?? [];
    items.push(...value.filter((item) => !items.some((have) => isDeepStrictEqual(have, item))));
    lists.set(listKey, items);
    return true;
  }

  /**
   * Raises `Import/PartialMapping` at an annotated spec node.
   *
   * @param pointer - the node's JSON pointer.
   * @param positions - where each spec node sits.
   * @param message - the sentence, naming what was kept and what was not.
   * @param collector - receives the finding.
   */
  public reportPartialMapping(
    pointer: string,
    positions: IPointerPositionIndex,
    message: string,
    collector: DiagnosticCollector,
  ): void {
    collector.add({
      code: importDiagnosticCodes.partialMapping,
      severity: DiagnosticSeverity.warning,
      message,
      location: {
        spec: this.specPointerService.locateNearest(positions, pointer),
        config: null,
        surface: null,
      },
      target: null,
      fix: 'Check the key in stainlex.yml, and set it by hand where the annotation meant otherwise.',
      detail:
        'Owner: F46. Reason: vendor spec annotations to config (M19 design §4.2), first value kept.',
    });
  }

  /** Keeps a scheme unless an earlier one has its shape, or its name with another shape. */
  private addScheme(
    scheme: IJsonObject,
    entry: IPlacedFragment,
    context: IPaginationSchemeDedupContext,
  ): void {
    const shape = this.omitName(scheme);
    const sameShape = context.schemes.find((kept) => isDeepStrictEqual(this.omitName(kept), shape));
    const name = scheme[schemeNameKey];
    if (sameShape !== undefined) {
      const keptName = sameShape[schemeNameKey];
      if (typeof name === 'string' && typeof keptName === 'string' && name !== keptName) {
        context.schemeRenames.set(name, keptName);
      }
      return;
    }
    if (context.schemes.some((kept) => kept[schemeNameKey] === name)) {
      this.reportPartialMapping(
        entry.pointer,
        context.positions,
        `The pagination scheme ${JSON.stringify(name ?? null)} is proposed twice with different shapes; the first is kept.`,
        context.collector,
      );
      return;
    }
    context.schemes.push(scheme);
  }

  /** Keeps a fragment unless it lands on, above or below an earlier one. */
  private keepUnlessConflicting(
    entry: IPlacedFragment,
    kept: IPlacedFragment[],
    positions: IPointerPositionIndex,
    collector: DiagnosticCollector,
  ): void {
    const { keyPath, value } = entry.fragment;
    const earlier = kept.find(({ fragment }) => this.isRelated(fragment.keyPath, keyPath));
    if (earlier === undefined) {
      kept.push(entry);
      return;
    }
    const isSameValue =
      earlier.fragment.keyPath.length === keyPath.length &&
      isDeepStrictEqual(earlier.fragment.value, value);
    if (!isSameValue) {
      this.reportPartialMapping(
        entry.pointer,
        positions,
        `The annotation at ${entry.pointer === '' ? '/' : entry.pointer} sets ${keyPath.join('.')}, which the annotation at ${earlier.pointer === '' ? '/' : earlier.pointer} already sets; the first is kept.`,
        collector,
      );
    }
  }

  /** A method fragment whose `paginated` names a dropped duplicate scheme, pointed at the kept one. */
  private renameScheme(
    fragment: IConfigFragment,
    schemeRenames: ReadonlyMap<string, string>,
  ): IConfigFragment {
    const { value } = fragment;
    const paginated = isJsonObject(value) ? value[paginatedKey] : undefined;
    const keptName = typeof paginated === 'string' ? schemeRenames.get(paginated) : undefined;
    if (!isJsonObject(value) || keptName === undefined) {
      return fragment;
    }
    return { keyPath: fragment.keyPath, value: { ...value, [paginatedKey]: keptName } };
  }

  /** A scheme without its name, which is all its shape is compared by. */
  private omitName(scheme: IJsonObject): JsonValue {
    return Object.fromEntries(Object.entries(scheme).filter(([key]) => key !== schemeNameKey));
  }

  /** Whether one key path is the other, or lies above or below it. */
  private isRelated(left: readonly string[], right: readonly string[]): boolean {
    const length = Math.min(left.length, right.length);
    return left.slice(0, length).every((segment, index) => segment === right[index]);
  }
}
