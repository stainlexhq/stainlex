import { GeneratedTypeKind, type IGeneratedType } from '@stainlex/writer-kit';

import { findClosingBracket, splitGoList } from '../constants/go-source-text.constant.js';

/** The built-ins a type is one of, with no parts. */
const scalarNames: readonly string[] = [
  'string',
  'int64',
  'float64',
  'bool',
  'any',
  'interface{}',
  'error',
];

/** What a list type starts with: a slice, or a variadic argument. */
const listPrefixes: readonly string[] = ['[]', '...'];

/** What a map type starts with. */
const mapPrefix = 'map';

/** `Name[…]`: a generic type and its arguments. */
const genericPattern = /^([\w.]+)\[(.*)\]$/;

/**
 * Reads a type of the SDK's own Go source back into a tree (F45, M20 task 1570): a pointer, a slice, a
 * map, a generic, a name or a built-in.
 */
export class GoTypeReaderService {
  /**
   * Reads a type.
   *
   * @param text - the type, on one line.
   * @returns the type.
   */
  readType(text: string): IGeneratedType {
    const base = { text, name: null, literal: null, parts: [], members: [] };
    const listPrefix = listPrefixes.find((prefix) => text.startsWith(prefix));
    if (listPrefix !== undefined) {
      const item = this.readType(text.slice(listPrefix.length));
      return { ...base, kind: GeneratedTypeKind.array, parts: [item] };
    }
    if (text.startsWith('*')) {
      const pointed = this.readType(text.slice(1));
      return { ...base, kind: GeneratedTypeKind.pointer, parts: [pointed] };
    }
    if (text.startsWith(`${mapPrefix}[`)) {
      const keyed = text.slice(mapPrefix.length);
      const end = findClosingBracket(keyed);
      const parts = [this.readType(keyed.slice(1, end)), this.readType(keyed.slice(end + 1))];
      return { ...base, kind: GeneratedTypeKind.map, parts };
    }
    const [, name = text, argumentText = ''] = genericPattern.exec(text) ?? [];
    return {
      ...base,
      kind: scalarNames.includes(name) ? GeneratedTypeKind.scalar : GeneratedTypeKind.reference,
      name,
      parts: splitGoList(argumentText).map((argument) => this.readType(argument)),
    };
  }
}
