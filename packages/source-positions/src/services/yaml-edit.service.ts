import { Document, isMap, isScalar, isSeq, parseDocument } from 'yaml';

import type { IYamlComment } from '../interfaces/i-yaml-comment.js';
import type { IYamlPairLocation } from '../interfaces/i-yaml-pair-location.js';

/**
 * Edits one key of a YAML document through the parser's document model, so comments, key order and
 * flow or block style survive everywhere the edit does not touch.
 *
 * @remarks
 * - Format-neutral like `YamlSourceService`: callers address keys by plain segments (one string per
 *   mapping key or sequence index, from the root) and attach their own path syntax.
 * - The document is printed back by the parser, not spliced, so text the parser normalises is
 *   rewritten even away from the edit: a flow mapping written over several lines is joined onto one,
 *   a flow sequence gains inner spaces (`[ a ]`) and some blank lines between sections are dropped.
 *   Comments, keys and values are never lost, and a file already in the printed form round-trips
 *   byte for byte. Output is LF, like everything stainlex writes (P3).
 * - `uniqueKeys: false`, as in `YamlSourceService`, so a file with a repeated key can still be edited.
 */
export class YamlEditService {
  /**
   * Writes a value at a key, adding the key, after its siblings, when it is absent.
   *
   * @param text - the YAML document.
   * @param segments - the key, from the root.
   * @param value - plain data to write; a mapping is written in flow style when empty (`{}`).
   * @returns the edited document. Setting a key to the value it already holds returns `text`
   *   unchanged in content.
   */
  setIn<TValue>(text: string, segments: readonly string[], value: TValue): string {
    const document = this.parse(text);
    document.setIn(segments, document.createNode(value));
    return this.print(document);
  }

  /**
   * Deletes a key and its value.
   *
   * @param text - the YAML document.
   * @param segments - the key, from the root.
   * @returns the edited document. A mapping left without keys prints as `{}`, so it stays a
   *   mapping rather than becoming `null`. Removing an absent key changes nothing.
   * @remarks
   * A key repeated in its mapping (kept by `uniqueKeys: false`) is removed every time it appears:
   * the parser's `deleteIn` takes only the first, but the copy the config was read from may be any.
   * Each pass removes one pair, so the loop ends.
   */
  removeIn(text: string, segments: readonly string[]): string {
    const document = this.parse(text);
    while (document.hasIn(segments)) {
      document.deleteIn(segments);
    }
    return this.print(document);
  }

  /**
   * Moves a key as a whole pair, its value and the comment lines above it, to another key path, adding the destination's missing
   * parents.
   *
   * @param text - the YAML document.
   * @param from - the key to move, from the root.
   * @param to - where the key goes, from the root.
   * @returns the edited document, or `text` itself when the source is absent. The destination's
   *   value is replaced when it already exists, so moving twice changes nothing the second time.
   *   A source mapping left without keys prints as `{}`.
   */
  moveIn(text: string, from: readonly string[], to: readonly string[]): string {
    const document = this.parse(text);
    const source = this.findPair(document, from);
    if (source === undefined || !isScalar(source.pair.key)) {
      return text;
    }
    this.detachPair(source);
    document.setIn(to, null);
    const placeholder = this.findPair(document, to);
    if (placeholder === undefined) {
      return text;
    }
    source.pair.key.value = to.at(-1);
    placeholder.map.items.splice(placeholder.map.items.indexOf(placeholder.pair), 1, source.pair);
    return this.print(document);
  }

  /** Finds the entry a key path names, or `undefined` when its parent is not a mapping or lacks it. */
  private findPair(document: Document, path: readonly string[]): IYamlPairLocation | undefined {
    const map = document.getIn(path.slice(0, -1), true);
    const pair = isMap(map)
      ? map.items.find(({ key }) => (isScalar(key) ? key.value : key) === path.at(-1))
      : undefined;
    return isMap(map) && pair !== undefined ? { map, pair } : undefined;
  }

  /**
   * Takes an entry out of its mapping. The parser files the comment above a mapping's first key on
   * the mapping itself, so it is handed to the key, which carries it away.
   */
  private detachPair({ map, pair }: IYamlPairLocation): void {
    if (map.items[0] === pair && map.commentBefore !== undefined && isScalar(pair.key)) {
      pair.key.commentBefore = map.commentBefore;
      map.commentBefore = undefined;
    }
    map.items.splice(map.items.indexOf(pair), 1);
  }

  /**
   * Turns a scalar into a flow mapping that holds it under one key, as a config entry written in
   * its short form (`retrieve: get /pets/{id}`) becomes its object form
   * (`retrieve: { endpoint: get /pets/{id} }`).
   *
   * @param text - the YAML document.
   * @param segments - the key whose value is turned, from the root.
   * @param key - the key the scalar is held under, for example `endpoint`.
   * @returns the edited document, or `text` itself when the key is absent or does not hold a
   *   scalar: a mapping is already in its object form, so expanding twice changes nothing. A
   *   comment after the scalar stays after the mapping. The scalar is quoted when the flow mapping
   *   needs it (`"get /pets/{id}"`).
   */
  expandIn(text: string, segments: readonly string[], key: string): string {
    const document = this.parse(text);
    const node = document.getIn(segments, true);
    if (!isScalar(node)) {
      return text;
    }
    const mapping = document.createNode({ [key]: node.value });
    mapping.flow = true;
    // The comment after the short form stays after the entry.
    mapping.comment = node.comment;
    document.setIn(segments, mapping);
    return this.print(document);
  }

  /**
   * Adds a string to the sequence at a key, adding the key, as a flow sequence after its siblings,
   * when it is absent.
   *
   * @param text - the YAML document.
   * @param segments - the key of the sequence, from the root.
   * @param item - the string to add.
   * @returns the edited document, or `text` itself when the sequence already lists the item or the
   *   key holds anything but a sequence (for example `skip: true`), so appending twice changes
   *   nothing.
   */
  appendIn(text: string, segments: readonly string[], item: string): string {
    const document = this.parse(text);
    const node = document.getIn(segments, true);
    if (node === undefined) {
      const sequence = document.createNode([item]);
      sequence.flow = true;
      document.setIn(segments, sequence);
      return this.print(document);
    }
    if (!isSeq(node) || node.items.some((entry) => isScalar(entry) && entry.value === item)) {
      return text;
    }
    node.add(document.createNode(item));
    return this.print(document);
  }

  /**
   * Tells whether a key is present.
   *
   * @param text - the YAML document.
   * @param segments - the key, from the root.
   * @returns `true` when the key exists, whatever its value (a key holding `null` counts).
   */
  hasIn(text: string, segments: readonly string[]): boolean {
    return this.parse(text).hasIn(segments);
  }

  /**
   * Reads a string value.
   *
   * @param text - the YAML document.
   * @param segments - the key, from the root.
   * @returns the value, or `null` when the key is absent or holds anything but a string.
   */
  readStringIn(text: string, segments: readonly string[]): string | null {
    const value = this.parse(text).getIn(segments);
    return typeof value === 'string' ? value : null;
  }

  /**
   * Renames a mapping key where it stands, keeping its value, its comments and its place among its
   * siblings.
   *
   * @param text - the YAML document.
   * @param segments - the key, from the root.
   * @param newName - the key's new name.
   * @returns the edited document, or `text` itself when the key is absent. A key repeated in its
   *   mapping is renamed at its first occurrence only.
   */
  renameKey(text: string, segments: readonly string[], newName: string): string {
    const document = this.parse(text);
    const parent = document.getIn(segments.slice(0, -1), true);
    const pair = isMap(parent)
      ? parent.items.find(({ key }) => isScalar(key) && key.value === segments.at(-1))
      : undefined;
    if (pair === undefined || !isScalar(pair.key)) {
      return text;
    }
    pair.key.value = newName;
    return this.print(document);
  }

  /**
   * Prints plain data as a new YAML document, with whole-line comments above chosen keys.
   *
   * @param value - plain data; mappings print in their key order.
   * @param comments - the comments to print, each above the key its path names; a path that names no
   *   key is ignored.
   * @returns the document: two-space indent, one line per scalar (no folding), LF, final newline.
   * @remarks
   * Only whole-line comments are written, so removing every line that starts with `#` leaves the data
   * exactly as printed without comments. A `Map` prints its entries in insertion order, which is how
   * a caller keeps a documented key order that a plain object cannot hold (JavaScript always lists an
   * integer-like key such as `2` first).
   */
  stringify<TValue>(value: TValue, comments: readonly IYamlComment[]): string {
    const document = new Document(value);
    for (const { segments, text } of comments) {
      const parent = document.getIn(segments.slice(0, -1), true);
      const pair = isMap(parent)
        ? parent.items.find(({ key }) => isScalar(key) && key.value === segments.at(-1))
        : undefined;
      if (pair !== undefined && isScalar(pair.key)) {
        const lines = text.split(/\r\n|\r|\n/).map((line) => ` ${line}`);
        pair.key.commentBefore = [pair.key.commentBefore, ...lines]
          .filter((line) => line !== undefined && line !== null)
          .join('\n');
      }
    }
    return document.toString({ indent: 2, lineWidth: 0 });
  }

  private parse(text: string): Document {
    return parseDocument(text, { uniqueKeys: false });
  }

  /** `lineWidth: 0` keeps long scalars on one line instead of folding them. */
  private print(document: Document): string {
    return document.toString({ lineWidth: 0 });
  }
}
