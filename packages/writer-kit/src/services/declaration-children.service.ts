import { type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';

import {
  listDocumentedFields,
  toFieldDocumentation,
  toInnerReference,
} from '../constants/documented-field.constant.js';
import { GeneratedTypeKind } from '../enums/generated-type-kind.enum.js';
import type { IDeclarationChildren } from '../interfaces/i-declaration-children.js';
import type { IDeclarationNode } from '../interfaces/i-declaration-node.js';
import type { IDeclarationWalk } from '../interfaces/i-declaration-walk.js';
import type { IDocumentedField } from '../interfaces/i-documented-field.js';
import type { IGeneratedDeclaration } from '../interfaces/i-generated-declaration.js';
import type { IGeneratedMember } from '../interfaces/i-generated-member.js';
import type { IGeneratedType } from '../interfaces/i-generated-type.js';
import type { ISdkJsonTypeDeclaration } from '../interfaces/i-sdk-json-type-declaration.js';
import type { ISdkJsonTypeNode } from '../interfaces/i-sdk-json-type-node.js';
import type { IDeclarationDialect } from '../ports/declaration-dialect.port.js';

/** The kinds with nothing below them. */
const leafKinds: readonly GeneratedTypeKind[] = [
  GeneratedTypeKind.scalar,
  GeneratedTypeKind.literal,
];

/** The kinds that hold many of their last part. */
const collectionKinds: readonly GeneratedTypeKind[] = [
  GeneratedTypeKind.array,
  GeneratedTypeKind.map,
];

/** The kinds made of other types. */
const variantKinds: readonly GeneratedTypeKind[] = [
  GeneratedTypeKind.union,
  GeneratedTypeKind.intersection,
];

/** The names a union's empty variant has: it is nullability, not a choice to document. */
const nullTypeNames: readonly string[] = ['null', 'undefined', 'None', 'nil'];

/**
 * Declares what is below a type in SDKJSON: an object's fields, a union's variants, an enum's values
 * (F45, D221, M20 task 1570).
 *
 * @remarks
 * - **Two sources, one tree.** Names, types and optionality come from the generated source; the
 *   description, deprecation, nullability and constraints from the SDK model's field of the same
 *   wire name.
 * - **Order.** Fields are in the SDK model's order, which is the shared field order
 *   (`schema-property-order.constant.ts`), whatever order the source writes them in (Go groups its
 *   `param.Opt` fields). A field the SDK model does not name keeps its place after them.
 * - **Models.** A type that is a declared model has no fields of its own here: it names the model,
 *   and `DeclarationTreeService` gives it the model's children, so each model is declared once.
 * - **Paths.** docs-ui reads a path below a method or model as opaque; `> (property) x`,
 *   `> (variant) n` and `> (member) n` are stainlex's own (UNCONFIRMED against Stainless's).
 */
export class DeclarationChildrenService {
  /**
   * @param dialect - names the language's nodes.
   */
  constructor(private readonly dialect: IDeclarationDialect) {}

  /**
   * Writes a type as the language's node, each reference to a declared model with its path.
   *
   * @param type - the type.
   * @param scope - the file that writes it.
   * @param walk - the run.
   * @returns the node.
   */
  toTypeNode(type: IGeneratedType, scope: string, walk: IDeclarationWalk): ISdkJsonTypeNode {
    return this.dialect.toTypeNode(type, ({ name }) => {
      const declaration = name === null ? null : walk.source.findDeclaration(name, scope);
      return declaration === null ? null : (walk.modelPaths.get(declaration)?.path ?? null);
    });
  }

  /**
   * Declares what is below a type.
   *
   * @param node - the type's place.
   * @param walk - the run, which receives the declarations.
   * @returns the paths below it, or the model that declares them.
   */
  addChildren(node: IDeclarationNode, walk: IDeclarationWalk): IDeclarationChildren {
    const { type, reference } = node;
    if (leafKinds.includes(type.kind)) {
      return { children: [] };
    }
    if (collectionKinds.includes(type.kind)) {
      return this.addLastPart({ ...node, reference: toInnerReference(reference) }, walk);
    }
    if (type.kind === GeneratedTypeKind.pointer) {
      return this.addLastPart(node, walk);
    }
    if (type.kind === GeneratedTypeKind.object) {
      return this.addFields(node, type.members, walk);
    }
    return variantKinds.includes(type.kind)
      ? this.addVariants(node, walk)
      : this.addReferenced(node, walk);
  }

  /**
   * Declares a type that stands alone, a variant or a response: a type of its own by its name and
   * fields, any other by reference.
   *
   * @param node - the type's place, whose path the declaration takes.
   * @param walk - the run, which receives the declaration.
   * @returns the path.
   */
  addType(node: IDeclarationNode, walk: IDeclarationWalk): string {
    const { path, type, scope, trail } = node;
    const declaration = type.name === null ? null : walk.source.findDeclaration(type.name, scope);
    const isOwnType =
      declaration !== null && !walk.modelPaths.has(declaration) && !trail.includes(declaration);
    if (isOwnType) {
      this.addDeclaration(node, declaration, {}, walk);
      return path;
    }
    this.put(path, walk, {
      kind: `${this.dialect.declarationPrefix}Reference`,
      stainlessPath: path,
      text: type.text,
      type: this.toTypeNode(type, scope, walk),
      typeText: type.text,
      children: [],
    });
    this.fill(path, this.addChildren(node, walk), walk);
    return path;
  }

  /**
   * Declares a named type: its fields, or what it stands for.
   *
   * @param node - the type's place, whose path the declaration takes.
   * @param declaration - the type as the source declares it.
   * @param documentation - what the SDK model says of it.
   * @param walk - the run, which receives the declaration.
   */
  addDeclaration(
    node: IDeclarationNode,
    declaration: IGeneratedDeclaration,
    documentation: Partial<ISdkJsonTypeDeclaration>,
    walk: IDeclarationWalk,
  ): void {
    const { objectKind, aliasKind } = this.dialect;
    const { type, scope } = declaration;
    this.put(node.path, walk, {
      kind: type === null ? objectKind : aliasKind,
      stainlessPath: node.path,
      ident: declaration.name,
      text: declaration.text,
      ...(type === null ? {} : { type: this.toTypeNode(type, scope, walk), typeText: type.text }),
      ...documentation,
      children: [],
    });
    this.fill(node.path, this.addDeclared(node, declaration, walk), walk);
  }

  /**
   * Declares a field or an argument.
   *
   * @param node - its place, its type and the SDK model's type of it.
   * @param member - the field as the source declares it.
   * @param field - what the SDK model says of it, or `null`.
   * @param walk - the run, which receives the declaration.
   * @returns its path.
   */
  addMember(
    node: IDeclarationNode,
    member: IGeneratedMember,
    field: IDocumentedField | null,
    walk: IDeclarationWalk,
  ): string {
    const { path, scope } = node;
    this.put(path, walk, {
      kind: `${this.dialect.declarationPrefix}Property`,
      stainlessPath: path,
      [this.dialect.propertyNameField]: member.name,
      text: member.text,
      type: this.toTypeNode(member.type, scope, walk),
      typeText: member.type.text,
      optional: member.isOptional,
      ...toFieldDocumentation(field, this.dialect.target),
      children: [],
    });
    this.fill(path, this.addChildren(node, walk), walk);
    return path;
  }

  /** Declares what is below the last part of a list, a map, a pointer or a wrapper. */
  private addLastPart(node: IDeclarationNode, walk: IDeclarationWalk): IDeclarationChildren {
    const part = node.type.parts.at(-1);
    return part === undefined ? { children: [] } : this.addChildren({ ...node, type: part }, walk);
  }

  /** Declares what is below a named type: a model by its path, a type of its own by its fields. */
  private addReferenced(node: IDeclarationNode, walk: IDeclarationWalk): IDeclarationChildren {
    const { type, scope, trail } = node;
    const declaration = type.name === null ? null : walk.source.findDeclaration(type.name, scope);
    if (declaration === null) {
      return type.parts.length > 0 && type.parts.every(isLiteral)
        ? this.addValues(node, type.parts, walk)
        : this.addLastPart(node, walk);
    }
    const model = walk.modelPaths.get(declaration);
    if (model !== undefined) {
      walk.sharedChildren.set(node.path, model.path);
      return { children: [], modelPath: model.modelPath };
    }
    return trail.includes(declaration)
      ? { children: [] }
      : this.addDeclared(node, declaration, walk);
  }

  /** Declares what is below a declaration: its constants, what it stands for, or its fields. */
  private addDeclared(
    node: IDeclarationNode,
    declaration: IGeneratedDeclaration,
    walk: IDeclarationWalk,
  ): IDeclarationChildren {
    const inner = {
      ...node,
      scope: declaration.scope,
      trail: [...node.trail, declaration],
    };
    if (declaration.constants.length > 0) {
      return this.addConstants(node.path, declaration.constants, walk);
    }
    return declaration.type === null
      ? this.addFields(inner, listMembers(declaration, walk), walk)
      : this.addChildren({ ...inner, type: declaration.type }, walk);
  }

  /** Declares an object's fields, in the shared field order. */
  private addFields(
    node: IDeclarationNode,
    members: readonly IGeneratedMember[],
    walk: IDeclarationWalk,
  ): IDeclarationChildren {
    const fields = node.fields ?? listDocumentedFields(node.reference);
    const rank = ({ wireName }: IGeneratedMember): number => {
      const index = fields.findIndex((field) => field.wireName === wireName);
      return index === -1 ? fields.length : index;
    };
    const children = [...members]
      .sort((first, second) => rank(first) - rank(second))
      .map((member) => {
        const field = fields.find(({ wireName }) => wireName === member.wireName) ?? null;
        const path = `${node.path} > (property) ${member.name}`;
        const reference = field?.type ?? null;
        return this.addMember(
          { ...node, path, type: member.type, reference, fields: null },
          member,
          field,
          walk,
        );
      });
    return { children };
  }

  /** Declares a union's variants, or its values when each is a literal; one variant is no choice. */
  private addVariants(node: IDeclarationNode, walk: IDeclarationWalk): IDeclarationChildren {
    const { type, reference } = node;
    const variants = type.parts.filter(
      ({ name }) => name === null || !nullTypeNames.includes(name),
    );
    const [only] = variants;
    if (variants.length === 1 && only !== undefined) {
      return this.addChildren({ ...node, type: only }, walk);
    }
    if (variants.every(isLiteral)) {
      return this.addValues(node, variants, walk);
    }
    const children = variants.map((variant, index) =>
      this.addType(
        {
          ...node,
          path: `${node.path} > (variant) ${index}`,
          type: variant,
          reference: findVariantReference(reference, index, variants.length),
        },
        walk,
      ),
    );
    return type.kind === GeneratedTypeKind.union
      ? { children, childrenParentSchema: 'union' }
      : { children };
  }

  /** Declares an enum's values, each by its literal. */
  private addValues(
    node: IDeclarationNode,
    values: readonly IGeneratedType[],
    walk: IDeclarationWalk,
  ): IDeclarationChildren {
    const children = values.map((value, index) => {
      const path = `${node.path} > (member) ${index}`;
      this.put(path, walk, {
        kind: `${this.dialect.declarationPrefix}Reference`,
        stainlessPath: path,
        text: value.text,
        type: this.toTypeNode(value, node.scope, walk),
        typeText: value.text,
        children: [],
      });
      return path;
    });
    return { children, childrenParentSchema: 'enum' };
  }

  /** Declares a Go enum's constants, each by its name and value. */
  private addConstants(
    parentPath: string,
    constants: readonly IGeneratedMember[],
    walk: IDeclarationWalk,
  ): IDeclarationChildren {
    const children = constants.map(({ name, text, type }, index) => {
      const path = `${parentPath} > (member) ${index}`;
      this.put(path, walk, {
        kind: `${this.dialect.declarationPrefix}Const`,
        stainlessPath: path,
        ident: name,
        text,
        type: this.toTypeNode(type.parts[0] ?? type, '', walk),
        typeText: (type.parts[0] ?? type).text,
        ...(type.literal === null ? {} : { value: type.literal }),
        children: [],
      });
      return path;
    });
    return { children, childrenParentSchema: 'enum' };
  }

  /** Keeps a declaration's place before the ones below it, so a parent comes before its children. */
  private put(path: string, walk: IDeclarationWalk, declaration: ISdkJsonTypeDeclaration): void {
    walk.types.set(path, declaration);
  }

  /** Completes a declaration with what is below it. */
  private fill(path: string, children: IDeclarationChildren, walk: IDeclarationWalk): void {
    const declaration = walk.types.get(path);
    if (declaration !== undefined) {
      walk.types.set(path, { ...declaration, ...children });
    }
  }
}

/** Whether a type is one literal value. */
function isLiteral({ kind }: IGeneratedType): boolean {
  return kind === GeneratedTypeKind.literal;
}

/** Finds the SDK model's type of a variant, when the source writes as many variants as it has. */
function findVariantReference(
  reference: TypeReference | null,
  index: number,
  count: number,
): TypeReference | null {
  return reference?.kind === TypeReferenceKind.union && reference.variants.length === count
    ? (reference.variants[index]?.type ?? null)
    : null;
}

/** Lists an object's fields, the ones it inherits first unless it declares them itself. */
function listMembers(
  declaration: IGeneratedDeclaration,
  walk: IDeclarationWalk,
): IGeneratedMember[] {
  const own = declaration.members;
  const inherited = declaration.heritage.flatMap(({ name }) => {
    const base = name === null ? null : walk.source.findDeclaration(name, declaration.scope);
    return base === null || base === declaration ? [] : listMembers(base, walk);
  });
  return [...inherited.filter(({ name }) => own.every((member) => member.name !== name)), ...own];
}
