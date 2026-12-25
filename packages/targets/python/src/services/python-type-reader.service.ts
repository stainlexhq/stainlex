import { GeneratedTypeKind, type IGeneratedType } from '@stainlex/writer-kit';

import { splitOutsideBrackets } from '../constants/python-source-text.constant.js';
import type { IPythonFieldType } from '../interfaces/i-python-field-type.js';

/** The built-ins a type is one of, with no parts. */
const scalarNames: readonly string[] = [
  'str',
  'int',
  'float',
  'bool',
  'object',
  'bytes',
  'None',
  'datetime',
  'date',
  'Any',
];

/** The generics that hold a list of their one argument. */
const arrayNames: readonly string[] = [
  'List',
  'list',
  'Iterable',
  'Sequence',
  'SequenceNotStr',
  'Tuple',
];

/** The generics that map their first argument to their second. */
const mapNames: readonly string[] = ['Dict', 'dict', 'Mapping'];

/** A `typing` name the module imports under another, beside a nested class of its name (`toLibraryName`). */
const renamedTypingPattern = /^(?:Typing)+(List|Dict|Iterable|Union|Optional)$/;

/** The types an argument has only to say it was left out. */
const omittedNames: readonly string[] = ['Omit', 'NotGiven'];

/** `Name[…]`: a generic and its arguments. */
const genericPattern = /^([\w.]+)\[(.*)\]$/;

/** The wire name in an `Annotated` type's `PropertyInfo`. */
const aliasPattern = /\balias="((?:\\.|[^"\\])*)"/;

/**
 * Reads an annotation of the SDK's own Python source back into a tree (F45, M20 task 1570).
 *
 * @remarks
 * Reads the annotations `PythonAnnotationService` writes and the ones the resource methods add
 * (`T | Omit`): `typing`'s generics, `X | Y`, `Literal` and dotted names.
 */
export class PythonTypeReaderService {
  /**
   * Reads a type.
   *
   * @param text - the annotation, on one line.
   * @returns the type. `Annotated[T, …]` is `T`, whose metadata is no part of the type.
   */
  readType(text: string): IGeneratedType {
    const base = { text, name: null, literal: null, parts: [], members: [] };
    const variants = splitOutsideBrackets(text, ' | ');
    if (variants.length > 1) {
      return { ...base, kind: GeneratedTypeKind.union, parts: this.readTypes(variants) };
    }
    const [, writtenName, argumentText = ''] = genericPattern.exec(text) ?? [];
    const name = writtenName?.replace(renamedTypingPattern, '$1');
    if (name === undefined) {
      const isScalar = scalarNames.includes(text);
      const kind = isScalar ? GeneratedTypeKind.scalar : GeneratedTypeKind.reference;
      return { ...base, kind, name: text };
    }
    const typeArguments = splitOutsideBrackets(argumentText, ',');
    return name === 'Annotated'
      ? this.readType(typeArguments[0] ?? 'object')
      : this.readGeneric(text, name, typeArguments);
  }

  /** Reads a generic: `Literal`'s arguments are values, any other's are types. */
  private readGeneric(
    text: string,
    name: string,
    typeArguments: readonly string[],
  ): IGeneratedType {
    const isLiteral = name === 'Literal';
    const parts = isLiteral ? typeArguments.map(readLiteral) : this.readTypes(typeArguments);
    return { kind: toGenericKind(name), text, name, literal: null, parts, members: [] };
  }

  /**
   * Reads a field's or an argument's annotation.
   *
   * @param text - the annotation, on one line.
   * @returns its type, wire name and whether it is marked required.
   */
  readFieldType(text: string): IPythonFieldType {
    const requiredText = /^Required\[(.*)\]$/.exec(text)?.[1];
    const annotation = requiredText ?? text;
    const variants = splitOutsideBrackets(annotation, ' | ');
    const given = variants.filter((variant) => !omittedNames.includes(variant));
    return {
      type: this.readType(given.length < variants.length ? given.join(' | ') : annotation),
      alias: annotation.startsWith('Annotated[') ? readAlias(annotation) : null,
      isMarkedRequired: requiredText !== undefined,
    };
  }

  /** Reads a list of types. */
  private readTypes(texts: readonly string[]): IGeneratedType[] {
    return texts.map((text) => this.readType(text));
  }
}

/**
 * Reads the wire name an annotation or a field's default gives.
 *
 * @param text - the source, with `PropertyInfo(alias="…")` or `FieldInfo(alias="…")` in it.
 * @returns the name, or `null` for none.
 */
export function readAlias(text: string): string | null {
  return aliasPattern.exec(text)?.[1] ?? null;
}

/** Says what a generic is: a list, a map, a union, or a reference with arguments. */
function toGenericKind(name: string): GeneratedTypeKind {
  if (arrayNames.includes(name)) {
    return GeneratedTypeKind.array;
  }
  if (mapNames.includes(name)) {
    return GeneratedTypeKind.map;
  }
  return name === 'Union' ? GeneratedTypeKind.union : GeneratedTypeKind.reference;
}

/** Reads one argument of `Literal`: a string, a boolean or a number. */
function readLiteral(text: string): IGeneratedType {
  const base = { kind: GeneratedTypeKind.literal, text, name: null, parts: [], members: [] };
  if (text.startsWith('"')) {
    return { ...base, literal: text.slice(1, -1).replace(/\\(["\\])/g, '$1') };
  }
  return { ...base, literal: text === 'True' || text === 'False' ? text === 'True' : Number(text) };
}
