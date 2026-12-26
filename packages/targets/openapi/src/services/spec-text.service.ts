import { type Document, isMap, isScalar, isSeq, type Scalar, type YAMLMap } from 'yaml';

import { toKeyText } from '../constants/document-key.constant.js';
import { listEffectivePairs } from '../constants/merge-key.constant.js';
import { SpecFormat } from '../enums/spec-format.enum.js';

/** One level of JSON indentation. */
const jsonIndent = '  ';

/** A JSON number (RFC 8259 §6), which a YAML number such as `0x1F` or `.inf` is not. */
const jsonNumberPattern = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/**
 * Writes a document as YAML or JSON text (F32).
 *
 * @remarks
 * - YAML never wraps a long line. A text that YAML 1.1 readers take for a boolean, a date or a
 *   number (`on`, `no`, `2020-01-01`) is quoted, because some docs hosts still use one.
 * - JSON is written from the document, not from plain data, which would reorder numeric keys and
 *   round large numbers.
 */
export class SpecTextService {
  /**
   * Writes the document.
   *
   * @param document - the document, with no alias.
   * @param format - the format.
   * @returns the text, ending in one newline.
   */
  write(document: Document, format: SpecFormat): string {
    return format === SpecFormat.json
      ? `${this.toJsonText(document.contents, '')}\n`
      : document.toString({ lineWidth: 0 });
  }

  /** Writes one node as JSON, its first line unindented and the others at `indent`. */
  private toJsonText(node: unknown, indent: string): string {
    if (isMap(node)) {
      return this.toBlockText('{', '}', this.listMembers(node, indent), indent);
    }
    if (isSeq(node)) {
      const items = node.items.map((item) => this.toJsonText(item, `${indent}${jsonIndent}`));
      return this.toBlockText('[', ']', items, indent);
    }
    return isScalar(node) ? this.toScalarText(node) : 'null';
  }

  /** Writes a value; a number with its own digits when JSON has that notation too. */
  private toScalarText({ value, source }: Scalar): string {
    return typeof value === 'number' && source !== undefined && jsonNumberPattern.test(source)
      ? source
      : JSON.stringify(value ?? null);
  }

  /** Writes a mapping's members, those of its merge keys included, as JSON has no merge key. */
  private listMembers(mapping: YAMLMap, indent: string): string[] {
    return listEffectivePairs(mapping).map(({ key, value }) => {
      const valueText = this.toJsonText(value, `${indent}${jsonIndent}`);
      return `${JSON.stringify(toKeyText(key))}: ${valueText}`;
    });
  }

  private toBlockText(
    open: string,
    close: string,
    members: readonly string[],
    indent: string,
  ): string {
    if (members.length === 0) {
      return `${open}${close}`;
    }
    const memberIndent = `\n${indent}${jsonIndent}`;
    return `${open}${memberIndent}${members.join(`,${memberIndent}`)}\n${indent}${close}`;
  }
}
