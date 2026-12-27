import {
  type Document,
  isAlias,
  isMap,
  isNode,
  isScalar,
  isSeq,
  LineCounter,
  type Pair,
  parseDocument,
  visit,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';

import { YamlSyntaxException } from '../exceptions/yaml-syntax.exception.js';
import type { IDuplicateKey } from '../interfaces/i-duplicate-key.js';
import type { IParsedYaml } from '../interfaces/i-parsed-yaml.js';
import type { ISourceEntry } from '../interfaces/i-source-entry.js';
import type { ISourcePosition } from '../interfaces/i-source-position.js';

/** The parser appends its own location to a message's first line; the exception already leads with it. */
const parserLocationSuffix = / at line \d+, column \d+:?$/;

/** How every Git LFS pointer file starts (the Git LFS pointer specification, v1). */
const lfsPointerStart = 'version https://git-lfs.github.com/spec/';

/**
 * Parses YAML or JSON bytes into plain data plus the source position of every key and sequence item.
 *
 * @remarks
 * One implementation for every YAML-shaped input, so the config's key paths and the spec's JSON
 * pointers resolve to the same positions by the same rules. It is format-neutral: callers address
 * nodes by plain segments and attach their own path syntax.
 */
export class YamlSourceService {
  /**
   * Refuses a Git LFS pointer, which is well-formed YAML (one line of text) and would otherwise be reported as a file
   * of the wrong shape.
   *
   * @param file - the file's name.
   * @param text - its text.
   * @throws YamlSyntaxException at the file's start, saying how to get the file itself.
   */
  private refuseLfsPointer(file: string, text: string): void {
    if (text.startsWith(lfsPointerStart)) {
      throw new YamlSyntaxException(
        { file, line: 1, column: 1 },
        `${file} is a Git LFS pointer, not the file itself; run "git lfs pull" to download it. An offline run reads an older revision without Git LFS, so there leave out --offline`,
      );
    }
  }

  /**
   * Parses one file.
   *
   * @param path - the file's name, copied into every position this parse reports.
   * @param rawBytes - the file exactly as read. It is decoded here and never modified, so a caller
   *   can still hash the bytes on disk, BOM included.
   * @returns the data, positions, repeated keys and source-ordered entries.
   * @throws YamlSyntaxException when the file is a Git LFS pointer, when the text is not a single well-formed YAML document, or when its
   *   aliases expand past the parser's limit (an alias bomb), located at its first alias.
   * @remarks
   * - `TextDecoder` drops a leading UTF-8 BOM, so the first character is column 1.
   * - `LineCounter` counts lines by `\n` alone, so a CRLF file reports the same line and column as
   *   its LF twin.
   * - `uniqueKeys: false` lets a repeated key through as data, so the caller can report it as its
   *   own coded finding with a position instead of losing the whole file to a parse error.
   * - The data is built before the positions are indexed: building it refuses an alias bomb at
   *   once, whereas the index, which follows aliases, would first walk every expansion.
   */
  parse(path: string, rawBytes: Uint8Array): IParsedYaml {
    const lineCounter = new LineCounter();
    const text = new TextDecoder().decode(rawBytes);
    this.refuseLfsPointer(path, text);
    const document = parseDocument(text, {
      lineCounter,
      uniqueKeys: false,
    });
    this.assertWellFormed(path, document);
    const data = this.toPlainData(path, document, lineCounter);
    const index = new YamlNodeIndex(path, document, lineCounter);
    index.addNode(document.contents, []);
    const positionsBySegments = new Map(
      index.entries.map((entry) => [JSON.stringify(entry.segments), entry.position]),
    );
    return {
      data,
      positionOf: (segments) => positionsBySegments.get(JSON.stringify(segments)) ?? null,
      // A mapping's repeats are found before its children are walked, so restore source order.
      duplicateKeys: index.duplicateKeys.toSorted((left, right) =>
        left.position.line === right.position.line
          ? left.position.column - right.position.column
          : left.position.line - right.position.line,
      ),
      entries: index.entries,
    };
  }

  /**
   * Builds a parsed document's plain data, turning the parser's refusal of an alias bomb ("Excessive
   * alias count…", a plain error) into a syntax error at the document's first alias.
   */
  private toPlainData(file: string, document: Document, lineCounter: LineCounter): unknown {
    try {
      return document.toJS();
    } catch (error) {
      if (!(error instanceof Error)) {
        throw error;
      }
      let offset = 0;
      visit(document, {
        Alias: (_key, alias) => {
          offset = alias.range?.[0] ?? 0;
          return visit.BREAK;
        },
      });
      const { line, col } = lineCounter.linePos(offset);
      throw new YamlSyntaxException({ file, line, column: col }, error.message);
    }
  }

  /**
   * Throws for the first syntax error. Warnings are not errors and are ignored.
   */
  private assertWellFormed(file: string, document: Document): void {
    const [firstError] = document.errors;
    if (firstError === undefined) {
      return;
    }
    const start = firstError.linePos?.[0];
    const [firstLine = firstError.message] = firstError.message.split('\n');
    throw new YamlSyntaxException(
      { file, line: start?.line ?? 1, column: start?.col ?? 1 },
      firstLine.replace(parserLocationSuffix, ''),
    );
  }
}

/**
 * Walks one parsed document's nodes and records every entry and repeated key.
 *
 * @remarks
 * Walks the YAML nodes, not the plain data, so that source order and positions survive. Where a
 * key repeats, the last occurrence is the one recorded, because it is the one `toJS()` keeps.
 */
class YamlNodeIndex {
  readonly entries: ISourceEntry[] = [];

  readonly duplicateKeys: IDuplicateKey[] = [];

  /** Guards against an anchor nested inside itself (`&a [*a]`), which would otherwise never end. */
  private readonly nodesBeingWalked = new Set<unknown>();

  constructor(
    private readonly file: string,
    private readonly document: Document,
    private readonly lineCounter: LineCounter,
  ) {}

  /**
   * Records a node's children. Scalars have none. An alias is followed to its anchored node, so
   * the keys reached through it report the anchor's position.
   */
  addNode(node: unknown, segments: readonly string[]): void {
    const resolved = isAlias(node) ? node.resolve(this.document) : node;
    if (this.nodesBeingWalked.has(resolved)) {
      return;
    }
    this.nodesBeingWalked.add(resolved);
    if (isMap(resolved)) {
      this.addMapping(resolved, segments);
    } else if (isSeq(resolved)) {
      this.addSequence(resolved, segments);
    }
    this.nodesBeingWalked.delete(resolved);
  }

  private addMapping(mapping: YAMLMap, segments: readonly string[]): void {
    const lastPairByKey = new Map<string, Pair>();
    for (const pair of mapping.items) {
      // A complex key (`? [a, b]`) has no segment a path can name.
      if (isScalar(pair.key)) {
        this.recordPair(pair, String(pair.key.value), lastPairByKey, segments);
      }
    }
    // A Map keeps an overwritten key at its first insertion point, which is the order `toJS()` gives.
    for (const [key, pair] of lastPairByKey) {
      const keySegments = [...segments, key];
      this.entries.push({
        segments: keySegments,
        isSequenceItem: false,
        position: this.toPosition(pair.key),
      });
      this.addNode(pair.value, keySegments);
    }
  }

  private recordPair(
    pair: Pair,
    key: string,
    lastPairByKey: Map<string, Pair>,
    segments: readonly string[],
  ): void {
    if (lastPairByKey.has(key)) {
      this.duplicateKeys.push({
        segments: [...segments, key],
        position: this.toPosition(pair.key),
      });
    }
    lastPairByKey.set(key, pair);
  }

  private addSequence(sequence: YAMLSeq, segments: readonly string[]): void {
    sequence.items.forEach((item, index) => {
      const itemSegments = [...segments, String(index)];
      this.entries.push({
        segments: itemSegments,
        isSequenceItem: true,
        position: this.toPosition(item),
      });
      this.addNode(item, itemSegments);
    });
  }

  private toPosition(node: unknown): ISourcePosition {
    const offset = isNode(node) ? (node.range?.[0] ?? 0) : 0;
    const { line, col } = this.lineCounter.linePos(offset);
    return { file: this.file, line, column: col };
  }
}
