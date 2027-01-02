import ts from 'typescript';

import { SurfaceMemberKind } from '../enums/surface-member-kind.enum.js';
import { SurfaceDeclarationKind } from '../enums/surface-declaration-kind.enum.js';
import type { ISurfaceDeclaration } from '../interfaces/i-surface-declaration.js';
import type { ISurfaceMember } from '../interfaces/i-surface-member.js';
import type { ISurfaceSignatureParameter } from '../interfaces/i-surface-signature-parameter.js';
import type { ISurfaceSignature } from '../interfaces/i-surface-signature.js';
import type { ISurfaceType } from '../interfaces/i-surface-type.js';
import { compareOrdinal, describeTypeText, type TypeTextWriter } from './surface-type-text.js';

/** The symbol flag behind each surface kind, in the order a merged declaration lists its kinds. */
const kindFlags: ReadonlyArray<readonly [SurfaceDeclarationKind, ts.SymbolFlags]> = [
  [SurfaceDeclarationKind.class, ts.SymbolFlags.Class],
  [SurfaceDeclarationKind.enum, ts.SymbolFlags.Enum],
  [SurfaceDeclarationKind.function, ts.SymbolFlags.Function],
  [SurfaceDeclarationKind.interface, ts.SymbolFlags.Interface],
  [SurfaceDeclarationKind.namespace, ts.SymbolFlags.Module],
  [SurfaceDeclarationKind.typeAlias, ts.SymbolFlags.TypeAlias],
  [SurfaceDeclarationKind.variable, ts.SymbolFlags.Variable],
];

/**
 * Says whether any of a symbol's declarations carries a modifier.
 *
 * @param symbol - the symbol.
 * @param flag - the modifier.
 * @returns `true` when one does.
 */
function hasModifier(symbol: ts.Symbol, flag: ts.ModifierFlags): boolean {
  return (symbol.declarations ?? []).some(
    (declaration) => (ts.getCombinedModifierFlags(declaration) & flag) !== 0,
  );
}

/**
 * Says whether a symbol is public or protected surface: it has a declaration, and none is private
 * by modifier or by a `#private` name.
 *
 * @param symbol - a member symbol.
 * @returns `true` for a public or protected member.
 */
export function isVisibleMember(symbol: ts.Symbol): boolean {
  const declarations = symbol.declarations ?? [];
  const isHashPrivate = declarations.some((declaration) => {
    const name = ts.getNameOfDeclaration(declaration);
    return name !== undefined && ts.isPrivateIdentifier(name);
  });
  return (
    declarations.length > 0 && !isHashPrivate && !hasModifier(symbol, ts.ModifierFlags.Private)
  );
}

/**
 * Gives a declaration's identity: its module and declared name. Every export path that reaches one
 * declaration (an alias, `default`) gives the same identity.
 *
 * @param declaration - the declaration.
 * @returns the key, `declaredIn:declaredName`.
 */
export function identifyDeclaration(declaration: ISurfaceDeclaration): string {
  return `${declaration.declaredIn ?? ''}:${declaration.declaredName}`;
}

/**
 * Says whether a member is protected.
 *
 * @param symbol - a visible member symbol.
 * @returns `true` when a declaration carries `protected`.
 */
export function isProtectedMember(symbol: ts.Symbol): boolean {
  return hasModifier(symbol, ts.ModifierFlags.Protected);
}

/**
 * Reads the type a property's declaration writes, if it writes one.
 *
 * @param declaration - a property, property signature or get accessor declaration.
 * @returns the written type node, or `undefined` for an unannotated or other declaration.
 */
function readWrittenType(declaration: ts.Declaration | undefined): ts.TypeNode | undefined {
  const isProperty =
    declaration !== undefined &&
    (ts.isPropertyDeclaration(declaration) ||
      ts.isPropertySignature(declaration) ||
      ts.isGetAccessorDeclaration(declaration));
  return isProperty ? declaration.type : undefined;
}

/**
 * Reads a member's name. A member keyed by a well-known symbol is named as its source writes it
 * (`[Symbol.asyncIterator]`), because the compiler's own name for it (`__@asyncIterator@2872`)
 * carries a symbol id that differs between programs.
 *
 * @param member - the member's symbol.
 * @param declaration - its declaration, if it has one.
 * @returns the name.
 */
function readMemberName(member: ts.Symbol, declaration: ts.Declaration | undefined): string {
  const name = declaration === undefined ? undefined : ts.getNameOfDeclaration(declaration);
  return name !== undefined && ts.isComputedPropertyName(name)
    ? `[${name.expression.getText()}]`
    : member.name;
}

/**
 * Says whether a static-side property is a class member, rather than a namespace export merged into
 * the class (`Client.Items`) or the implicit `prototype`.
 *
 * @param symbol - a property of the class's static side.
 * @returns `true` for a declared static member.
 */
function isStaticClassMember(symbol: ts.Symbol): boolean {
  return (symbol.declarations ?? []).some((declaration) => ts.isClassLike(declaration.parent));
}

/**
 * Builds a member that has signatures and no type: a constructor, or an interface's call or
 * construct signatures.
 *
 * @param name - the member's name.
 * @param kind - its kind.
 * @param signatures - its signatures.
 * @returns the member.
 */
function toSignatureMember(
  name: string,
  kind: SurfaceMemberKind,
  signatures: ISurfaceSignature[],
): ISurfaceMember {
  const flags = { isStatic: false, isProtected: false, isReadonly: false, isOptional: false };
  return { name, kind, ...flags, type: null, signatures };
}

/**
 * Says whether a written type is `typeof f` for a function `f`.
 *
 * @param checker - the program's type checker.
 * @param written - the written type.
 * @returns `true` for a function's type query; `false` for a class's (`typeof Client`) or any other type.
 */
function isFunctionQuery(checker: ts.TypeChecker, written: ts.TypeNode): boolean {
  const queried = ts.isTypeQueryNode(written)
    ? checker.getTypeFromTypeNode(written).getSymbol()
    : undefined;
  return queried !== undefined && (queried.flags & ts.SymbolFlags.Function) !== 0;
}

/**
 * Describes the declarations of one program for its surface model.
 */
export class DeclarationDescriber {
  /**
   * @param checker - the program's type checker.
   * @param writer - writes written types, resolving their references.
   */
  constructor(
    readonly checker: ts.TypeChecker,
    private readonly writer: TypeTextWriter,
  ) {}

  /**
   * Describes the declaration a public export resolves to.
   *
   * @param symbol - the resolved declaration symbol (never an alias).
   * @param declaredName - the name it is declared under.
   * @param declaredIn - the module it is declared in.
   * @returns the surface declaration.
   */
  describeDeclaration(
    symbol: ts.Symbol,
    declaredName: string,
    declaredIn: string | null,
  ): ISurfaceDeclaration {
    const declarations = symbol.declarations ?? [];
    const aliasDeclaration = declarations.find(ts.isTypeAliasDeclaration);
    const variableDeclaration = declarations.find(ts.isVariableDeclaration);
    let type: ISurfaceType | null = null;
    if (aliasDeclaration !== undefined) {
      type = this.writer.describe(aliasDeclaration.type);
    } else if (variableDeclaration !== undefined) {
      type = this.describeSymbolType(symbol, variableDeclaration.type);
    }
    const isFunction = (symbol.flags & ts.SymbolFlags.Function) !== 0;
    return {
      declaredName,
      declaredIn,
      kinds: kindFlags.filter(([, flag]) => (symbol.flags & flag) !== 0).map(([kind]) => kind),
      bases: declarations
        .flatMap((declaration) =>
          ts.isClassLike(declaration) || ts.isInterfaceDeclaration(declaration)
            ? (declaration.heritageClauses ?? [])
            : [],
        )
        .flatMap((clause) => clause.types.map((base) => this.writer.write(base))),
      type,
      members: this.listMembers(symbol),
      signatures: isFunction ? this.describeSignatures(this.checker.getTypeOfSymbol(symbol)) : [],
    };
  }

  /**
   * Describes the call signatures of a type, overloads in declaration order.
   *
   * @param type - the type.
   * @returns the signatures.
   */
  describeSignatures(type: ts.Type): ISurfaceSignature[] {
    return type.getCallSignatures().map((signature) => this.describeSignature(signature));
  }

  /**
   * Describes one call or construct signature.
   *
   * @param signature - the signature.
   * @returns the surface signature; the return type is the written one, else the computed one (a
   *   constructor's instance type).
   */
  private describeSignature(signature: ts.Signature): ISurfaceSignature {
    // A synthesised signature (an implicit constructor) has no declaration, or none that writes a type.
    const declaration = signature.declaration;
    const writtenReturn =
      declaration === undefined || ts.isJSDocSignature(declaration) ? undefined : declaration.type;
    return {
      parameters: signature
        .getParameters()
        .map((parameter, index) => this.describeParameter(parameter, index)),
      returnType:
        writtenReturn === undefined
          ? this.describeComputedType(signature.getReturnType())
          : this.writer.describe(writtenReturn),
    };
  }

  /**
   * Describes a symbol's type from its written annotation, or from the compiler when there is none.
   * `typeof f` of a function reads as the function's signature, as it does where the source leaves
   * the annotation out (`static toFile = Uploads.toFile`): the two are one type.
   *
   * @param symbol - the symbol.
   * @param written - the annotation, if any.
   * @returns the surface type.
   */
  private describeSymbolType(symbol: ts.Symbol, written: ts.TypeNode | undefined): ISurfaceType {
    return written === undefined || isFunctionQuery(this.checker, written)
      ? this.describeComputedType(this.checker.getTypeOfSymbol(symbol))
      : this.writer.describe(written);
  }

  /**
   * Describes a type the compiler computed. It is printed with no enclosing declaration: printed
   * from a declaration in another file, a type out of scope there reads as an `import("…")` path.
   *
   * @param type - the type.
   * @returns the surface type, through the same normaliser as a written type.
   */
  private describeComputedType(type: ts.Type): ISurfaceType {
    return describeTypeText(
      this.checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation),
    );
  }

  /**
   * Describes one parameter of a signature.
   *
   * @param parameter - the parameter's symbol.
   * @param index - its position, which names a destructured parameter (`arg0`).
   * @returns the surface parameter.
   */
  private describeParameter(parameter: ts.Symbol, index: number): ISurfaceSignatureParameter {
    const declaration = parameter.valueDeclaration;
    if (declaration === undefined || !ts.isParameter(declaration)) {
      const type = this.describeSymbolType(parameter, undefined);
      return { name: parameter.name, isOptional: false, isRest: false, type };
    }
    return {
      name: ts.isIdentifier(declaration.name) ? declaration.name.text : `arg${String(index)}`,
      isOptional: this.checker.isOptionalParameter(declaration),
      isRest: declaration.dotDotDotToken !== undefined,
      type: this.describeSymbolType(parameter, declaration.type),
    };
  }

  /**
   * Describes one visible property or method.
   *
   * @param member - the member's symbol.
   * @param isStatic - whether it is a static class member.
   * @returns the surface member.
   */
  private describeMember(member: ts.Symbol, isStatic: boolean): ISurfaceMember {
    const declaration = member.valueDeclaration ?? member.declarations?.[0];
    const isMethod = (member.flags & ts.SymbolFlags.Method) !== 0;
    return {
      name: readMemberName(member, declaration),
      kind: isMethod ? SurfaceMemberKind.method : SurfaceMemberKind.property,
      isStatic,
      isProtected: isProtectedMember(member),
      isReadonly: hasModifier(member, ts.ModifierFlags.Readonly),
      isOptional: (member.flags & ts.SymbolFlags.Optional) !== 0,
      type: isMethod ? null : this.describeSymbolType(member, readWrittenType(declaration)),
      signatures: isMethod ? this.describeSignatures(this.checker.getTypeOfSymbol(member)) : [],
    };
  }

  /**
   * Lists the members a type has without a name: its index signatures, and its call and construct
   * signatures (a callable or constructable interface).
   *
   * @param type - an interface's, class instance's or object alias's type.
   * @returns the members.
   */
  private listUnnamedMembers(type: ts.Type): ISurfaceMember[] {
    const indexMembers = this.checker.getIndexInfosOfType(type).map((info): ISurfaceMember => {
      const keyType = this.checker.typeToString(info.keyType);
      return {
        ...toSignatureMember(`[${keyType}]`, SurfaceMemberKind.indexSignature, []),
        isReadonly: info.isReadonly,
        type:
          info.declaration === undefined
            ? this.describeComputedType(info.type)
            : this.writer.describe(info.declaration.type),
      };
    });
    const calls = type.getCallSignatures().map((signature) => this.describeSignature(signature));
    const constructs = type
      .getConstructSignatures()
      .map((signature) => this.describeSignature(signature));
    return [
      ...indexMembers,
      ...(calls.length > 0
        ? [toSignatureMember('()', SurfaceMemberKind.callSignature, calls)]
        : []),
      ...(constructs.length > 0
        ? [toSignatureMember('new()', SurfaceMemberKind.constructSignature, constructs)]
        : []),
    ];
  }

  /**
   * Lists a declaration's members (see {@link ISurfaceDeclaration.members}).
   *
   * @param symbol - the resolved declaration symbol.
   * @returns the members, sorted by name, instance before static.
   */
  private listMembers(symbol: ts.Symbol): ISurfaceMember[] {
    const aliasNode = symbol.declarations?.find(ts.isTypeAliasDeclaration)?.type;
    const isObjectAlias =
      aliasNode !== undefined &&
      (ts.isTypeLiteralNode(aliasNode) || ts.isIntersectionTypeNode(aliasNode));
    const hasInstanceMembers =
      (symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface)) !== 0 || isObjectAlias;
    const members: ISurfaceMember[] = [];
    if (hasInstanceMembers) {
      const instanceType = this.checker.getDeclaredTypeOfSymbol(symbol);
      const properties = instanceType.getProperties().filter(isVisibleMember);
      members.push(
        ...properties.map((member) => this.describeMember(member, false)),
        ...this.listUnnamedMembers(instanceType),
      );
    }
    if ((symbol.flags & ts.SymbolFlags.Class) !== 0) {
      members.push(...this.listClassStaticSide(symbol));
    }
    members.push(...this.listEnumMembers(symbol));
    return members.sort((left, right) => {
      const byName = compareOrdinal(left.name, right.name);
      return byName === 0 ? Number(left.isStatic) - Number(right.isStatic) : byName;
    });
  }

  /**
   * Lists an enum's members, each with its constant value as its type text, so a removed member or a
   * changed value shows. A member whose value is not a compile-time constant reads as its initializer.
   *
   * @param symbol - the resolved declaration symbol; a symbol that is no enum has none.
   * @returns the members, readonly, in declaration order; {@link listMembers} sorts them.
   */
  private listEnumMembers(symbol: ts.Symbol): ISurfaceMember[] {
    const declarations = (symbol.declarations ?? []).filter(ts.isEnumDeclaration);
    return declarations
      .flatMap((declaration) => declaration.members)
      .map((member): ISurfaceMember => {
        const value = this.checker.getConstantValue(member);
        const text =
          value === undefined ? (member.initializer?.getText() ?? '') : JSON.stringify(value);
        const name =
          ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)
            ? member.name.text
            : member.name.getText();
        return {
          ...toSignatureMember(name, SurfaceMemberKind.enumMember, []),
          isReadonly: true,
          type: { text, isNullable: false, isUndefinable: false },
        };
      });
  }

  /**
   * Lists a class's static members and its constructor.
   *
   * @param symbol - the class symbol.
   * @returns the members.
   */
  private listClassStaticSide(symbol: ts.Symbol): ISurfaceMember[] {
    const staticSide = this.checker.getTypeOfSymbol(symbol);
    const statics = staticSide.getProperties().filter(isStaticClassMember).filter(isVisibleMember);
    const constructors = staticSide
      .getConstructSignatures()
      .map((signature) => this.describeSignature(signature));
    return [
      ...statics.map((member) => this.describeMember(member, true)),
      toSignatureMember('constructor', SurfaceMemberKind.constructor, constructors),
    ];
  }
}
