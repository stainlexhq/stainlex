import {
  type Document,
  isCollection,
  isNode,
  isSeq,
  type LineCounter,
  type Node,
  type Pair,
  type ToStringOptions,
  visit,
} from 'yaml';

import type { IValueOffset } from '../interfaces/i-value-offset.js';

/**
 * Reads how a YAML spec is laid out, so that a changed copy differs from it only where it changed
 * (F32).
 *
 * @remarks
 * A document has one setting for each choice, so a spec that mixes two styles is written in the one
 * it uses most.
 */
export class SpecLayoutService {
  /**
   * Reads the layout.
   *
   * @param document - the spec as it was parsed, before any change.
   * @param text - its text.
   * @param lineCounter - the line starts the parser recorded.
   * @returns the writer's options: the indentation, whether a list is indented below its key, and
   *   whether braces and brackets are padded. A choice the spec does not show has no option.
   */
  readLayout(document: Document, text: string, lineCounter: LineCounter): ToStringOptions {
    const mappingOffsets = new Map<number, number>();
    const listVotes = { indented: 0, flush: 0 };
    const paddingVotes = { padded: 0, tight: 0 };
    visit(document, {
      Pair: (_key, pair) => {
        const offset = this.measureOffset(pair, lineCounter);
        if (offset?.isList === true) {
          listVotes[offset.columns > 0 ? 'indented' : 'flush'] += 1;
        } else if (offset !== null && offset.columns > 0) {
          mappingOffsets.set(offset.columns, (mappingOffsets.get(offset.columns) ?? 0) + 1);
        }
      },
      Collection: (_key, { flow, items, range }) => {
        const next = flow === true && items.length > 0 && range ? text[range[0] + 1] : '\n';
        if (next !== '\n' && next !== '\r') {
          paddingVotes[next === ' ' ? 'padded' : 'tight'] += 1;
        }
      },
    });
    const [indent] = [...mappingOffsets].sort(([, left], [, right]) => right - left)[0] ?? [];
    return {
      ...(indent === undefined ? {} : { indent }),
      indentSeq: listVotes.indented >= listVotes.flush,
      flowCollectionPadding: paddingVotes.padded >= paddingVotes.tight,
    };
  }

  /** Measures a pair whose value is a block collection on the lines below its key; else `null`. */
  private measureOffset({ key, value }: Pair, lineCounter: LineCounter): IValueOffset | null {
    if (!isNode(key) || !isCollection(value) || value.flow === true) {
      return null;
    }
    const keyPosition = this.findPosition(key, lineCounter);
    const valuePosition = this.findPosition(value, lineCounter);
    if (keyPosition === null || valuePosition === null || keyPosition.line === valuePosition.line) {
      return null;
    }
    return { columns: valuePosition.col - keyPosition.col, isList: isSeq(value) };
  }

  private findPosition(
    { range }: Node,
    lineCounter: LineCounter,
  ): ReturnType<LineCounter['linePos']> | null {
    return range ? lineCounter.linePos(range[0]) : null;
  }
}
