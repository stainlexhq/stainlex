import { isDeepStrictEqual } from 'node:util';

import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/sdk-model';
import { isMap, isNode, isSeq, type Node, Pair, type YAMLMap, type YAMLSeq } from 'yaml';

import { toKeyText } from '../constants/document-key.constant.js';
import { isMergeKey } from '../constants/merge-key.constant.js';
import type { IDocumentUpdate } from '../interfaces/i-document-update.js';
import type { SpecDocumentService } from './spec-document.service.js';

/**
 * Changes a document until it holds the given data, touching only what differs (F32).
 *
 * @remarks
 * `openapi.transforms` run on plain data, which has no comments, no order for numeric keys and no
 * large numbers. So the transformed data is never written out: its differences are applied to the
 * document the user wrote, and everything the transforms left alone keeps its notation. A new key
 * goes after the key it follows in the data. The work grows with the size of the document.
 */
export class SpecDocumentUpdateService {
  /**
   * @param specDocumentService - builds the nodes of new values.
   */
  constructor(private readonly specDocumentService: SpecDocumentService) {}

  /**
   * Applies the data to the document.
   *
   * @param update - the document, which is changed in place, and the numbers to keep exact.
   * @param data - what the document must hold.
   */
  applyData(update: IDocumentUpdate, data: IJsonObject): void {
    update.document.contents = this.updateNode(update, update.document.contents, data);
  }

  /** Gives the node that holds a value: the same node, changed inside where it differs, or a new one. */
  private updateNode(update: IDocumentUpdate, node: unknown, value: JsonValue): Node {
    if (isMap(node) && isJsonObject(value)) {
      this.updateMapping(update, node, value);
      return node;
    }
    if (isSeq(node) && isJsonArray(value)) {
      this.updateSequence(update, node, value);
      return node;
    }
    return isNode(node) && this.isEqual(update, node, value) ? node : this.create(update, value);
  }

  private updateMapping(update: IDocumentUpdate, mapping: YAMLMap, data: IJsonObject): void {
    // A repeated key keeps its last value, as the spec loader does.
    const pairsByKey = new Map(mapping.items.map((pair) => [toKeyText(pair.key), pair]));
    const addedAfter = new Map<string | null, Pair[]>();
    let previousKey: string | null = null;
    for (const [key, value] of Object.entries(data)) {
      const pair = pairsByKey.get(key);
      if (pair === undefined) {
        const added = new Pair(update.document.createNode(key), this.create(update, value));
        addedAfter.set(previousKey, [...(addedAfter.get(previousKey) ?? []), added]);
      } else {
        pair.value = this.updateNode(update, pair.value, value);
        previousKey = key;
      }
    }
    // Several merge keys all merge, though plain data holds only the last.
    const keptPairs = mapping.items.filter((pair) => {
      const key = toKeyText(pair.key);
      return Object.hasOwn(data, key) && (pairsByKey.get(key) === pair || isMergeKey(pair.key));
    });
    mapping.items = [
      ...(addedAfter.get(null) ?? []),
      ...keptPairs.flatMap((pair) => {
        const key = toKeyText(pair.key);
        return [pair, ...(pairsByKey.get(key) === pair ? (addedAfter.get(key) ?? []) : [])];
      }),
    ];
  }

  /**
   * Updates a list. When its length changed, the items equal at its start and at its end stay, and
   * only the ones between are updated, added or removed.
   */
  private updateSequence(
    update: IDocumentUpdate,
    sequence: YAMLSeq,
    values: readonly JsonValue[],
  ): void {
    const { items } = sequence;
    const shorterLength = Math.min(items.length, values.length);
    const hasNewLength = items.length !== values.length;
    let startLength = 0;
    while (
      hasNewLength &&
      startLength < shorterLength &&
      this.isEqual(update, items[startLength], values[startLength])
    ) {
      startLength += 1;
    }
    let endLength = 0;
    while (
      hasNewLength &&
      endLength < shorterLength - startLength &&
      this.isEqual(update, items.at(-1 - endLength), values.at(-1 - endLength))
    ) {
      endLength += 1;
    }
    const middleItems = items.slice(startLength, items.length - endLength);
    sequence.items = [
      ...items.slice(0, startLength),
      ...values
        .slice(startLength, values.length - endLength)
        .map((value, index) => this.updateNode(update, middleItems[index], value)),
      ...items.slice(items.length - endLength),
    ];
  }

  private isEqual({ document }: IDocumentUpdate, node: unknown, value: unknown): boolean {
    return isDeepStrictEqual(isNode(node) ? node.toJS(document) : node, value);
  }

  private create({ document, exactNumbers }: IDocumentUpdate, value: JsonValue): Node {
    return this.specDocumentService.createNode(document, value, exactNumbers);
  }
}
