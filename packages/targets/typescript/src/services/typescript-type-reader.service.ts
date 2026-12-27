import {
  GeneratedTypeKind,
  type IGeneratedMember,
  type IGeneratedType,
} from '@stainlex/writer-kit';
import ts from 'typescript';

import type { IMemberOptionality } from '../interfaces/i-member-optionality.js';

/** The keyword types, by syntax kind. */
const keywordNames: ReadonlyMap<ts.SyntaxKind, string> = new Map([
  [ts.SyntaxKind.StringKeyword, 'string'],
  [ts.SyntaxKind.NumberKeyword, 'number'],
  [ts.SyntaxKind.BooleanKeyword, 'boolean'],
  [ts.SyntaxKind.UnknownKeyword, 'unknown'],
  [ts.SyntaxKind.UndefinedKeyword, 'undefined'],
  [ts.SyntaxKind.VoidKeyword, 'void'],
  [ts.SyntaxKind.AnyKeyword, 'any'],
  [ts.SyntaxKind.NeverKeyword, 'never'],
]);

/** The references that are a list of their one argument. */
const arrayNames: readonly string[] = ['Array', 'ReadonlyArray', 'globalThis.Array'];

/** The references that are a map of their second argument. */
const mapNames: readonly string[] = ['Record', 'globalThis.Record'];

/** The parts of `IGeneratedType` a kind without them leaves empty. */
const emptyParts = { name: null, literal: null, parts: [], members: [] };

/**
 * Reads a type of the SDK's own TypeScript source back into a tree (F45, M20 task 1570).
 *
 * @remarks
 * The compiler's parser reads it, so any type the writer can spell is read; one with no kind here,
 * such as a function type, is a scalar with its whole text as its name.
 */
export class TypeScriptTypeReaderService {
  /**
   * Reads a type.
   *
   * @param node - the parsed type.
   * @returns the type, its text on one line.
   */
  readType(node: ts.TypeNode): IGeneratedType {
    if (ts.isParenthesizedTypeNode(node)) {
      return this.readType(node.type);
    }
    const base = { ...emptyParts, text: toOneLine(node.getText()) };
    if (ts.isUnionTypeNode(node)) {
      return { ...base, kind: GeneratedTypeKind.union, parts: this.readTypes(node.types) };
    }
    if (ts.isIntersectionTypeNode(node)) {
      return { ...base, kind: GeneratedTypeKind.intersection, parts: this.readTypes(node.types) };
    }
    if (ts.isTypeReferenceNode(node)) {
      return { ...base, ...this.readReference(node) };
    }
    return { ...base, ...this.readPlain(node, base.text) };
  }

  /** Reads a type with no name or variants: `T[]`, `{ … }`, a literal or a keyword. */
  private readPlain(
    node: ts.TypeNode,
    text: string,
  ): Partial<IGeneratedType> & Pick<IGeneratedType, 'kind'> {
    if (ts.isArrayTypeNode(node)) {
      return { kind: GeneratedTypeKind.array, parts: [this.readType(node.elementType)] };
    }
    if (ts.isTypeLiteralNode(node)) {
      return { kind: GeneratedTypeKind.object, members: this.readMembers(node.members) };
    }
    return ts.isLiteralTypeNode(node)
      ? readLiteral(node.literal)
      : { kind: GeneratedTypeKind.scalar, name: keywordNames.get(node.kind) ?? text };
  }

  /** Reads a list of types. */
  private readTypes(nodes: readonly ts.TypeNode[]): IGeneratedType[] {
    return nodes.map((node) => this.readType(node));
  }

  /**
   * Reads the properties of an interface or an object type. An index signature is no property.
   *
   * @param members - the parsed members.
   * @returns the properties, in source order; `T | undefined` is `T`, optional.
   */
  readMembers(members: ts.NodeArray<ts.TypeElement>): IGeneratedMember[] {
    return members.filter(ts.isPropertySignature).flatMap(({ name, type, questionToken }) => {
      if (type === undefined) {
        return [];
      }
      const isMarkedOptional = questionToken !== undefined;
      return [this.toMember(name, type, { isMarkedOptional, hasDefault: false })];
    });
  }

  /**
   * Reads a property or an argument.
   *
   * @param nameNode - its name, quoted or not.
   * @param typeNode - its type.
   * @param optionality - whether it is marked `?`, and whether it has a default: either lets a caller
   *   leave it out, and only the mark is in its text.
   * @returns the member, its wire name its own, as a TypeScript property is spelled as sent.
   */
  toMember(
    nameNode: ts.PropertyName | ts.BindingName,
    typeNode: ts.TypeNode,
    { isMarkedOptional, hasDefault }: IMemberOptionality,
  ): IGeneratedMember {
    const name = ts.isStringLiteral(nameNode) ? nameNode.text : nameNode.getText();
    const type = this.readType(typeNode);
    const text = `${nameNode.getText()}${isMarkedOptional ? '?' : ''}: ${type.text}`;
    return { name, wireName: name, type, isOptional: isMarkedOptional || hasDefault, text };
  }

  /** Reads a named type: a list, a map, or a reference with its arguments. */
  private readReference(
    node: ts.TypeReferenceNode,
  ): Pick<IGeneratedType, 'kind' | 'name' | 'parts'> {
    const name = node.typeName.getText();
    const parts = this.readTypes(node.typeArguments ?? []);
    if (arrayNames.includes(name)) {
      return { kind: GeneratedTypeKind.array, name: null, parts };
    }
    return mapNames.includes(name)
      ? { kind: GeneratedTypeKind.map, name: null, parts }
      : { kind: GeneratedTypeKind.reference, name, parts };
  }
}

/**
 * Writes source text on one line, as a declaration's `text` holds it.
 *
 * @param source - the source, possibly over several lines.
 * @returns the text, each run of whitespace one space.
 */
export function toOneLine(source: string): string {
  return source.replace(/\s+/g, ' ').trim();
}

/** Reads a literal type: `null` is a scalar, any other its value. */
function readLiteral(
  literal: ts.LiteralTypeNode['literal'],
): Pick<IGeneratedType, 'kind' | 'name' | 'literal'> {
  if (literal.kind === ts.SyntaxKind.NullKeyword) {
    return { kind: GeneratedTypeKind.scalar, name: 'null', literal: null };
  }
  if (ts.isStringLiteral(literal)) {
    return { kind: GeneratedTypeKind.literal, name: null, literal: literal.text };
  }
  const text = literal.getText();
  const value = text === 'true' || text === 'false' ? text === 'true' : Number(text);
  return { kind: GeneratedTypeKind.literal, name: null, literal: value };
}
