import type { IParameterModel } from '@stainlex/sdk-model';
import {
  GeneratedTypeKind,
  type IDeclarationDialect,
  type IGeneratedMember,
  type IGeneratedMethod,
  type IGeneratedType,
  type ILocatedResourceMethod,
  type ISdkJsonMethodDeclaration,
  type ISdkJsonTypeMember,
  type ISdkJsonTypeNode,
  type ReferenceResolver,
} from '@stainlex/writer-kit';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { ITypeScriptDeclarationSource } from '../interfaces/i-typescript-declaration-source.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** The type of a method's last argument, which no page documents. */
const requestOptionsType = 'RequestOptions';

/** The scalars docs-ui has a node for, by the name the source writes (`typescript.tsx:115-131@5ae2b1f`). */
const scalarKinds: ReadonlyMap<string, string> = new Map([
  ['string', 'TSTypeString'],
  ['number', 'TSTypeNumber'],
  ['boolean', 'TSTypeBoolean'],
  ['unknown', 'TSTypeUnknown'],
  ['undefined', 'TSTypeUndefined'],
  ['null', 'TSTypeNull'],
  ['void', 'TSTypeVoid'],
  ['any', 'TSTypeAny'],
  ['never', 'TSTypeNever'],
]);

/** The nodes of a type made of others. */
const variantNodeKinds: ReadonlyMap<GeneratedTypeKind, string> = new Map([
  [GeneratedTypeKind.union, 'TSTypeUnion'],
  [GeneratedTypeKind.intersection, 'TSTypeIntersection'],
]);

/**
 * Names the nodes of the TypeScript declarations in SDKJSON (F45, D221, M20 task 1570).
 *
 * @remarks
 * The node set docs-ui reads (docs-platform `packages/docs-ui/src/languages/typescript.tsx@5ae2b1f`):
 * `TSDecl…` for a declaration, `TSType…` for a type. A `Record` is a reference with its two
 * arguments, as TypeScript has no map node.
 */
export class TypeScriptDeclarationDialectService implements IDeclarationDialect {
  readonly target = typescriptTarget;

  readonly declarationPrefix = 'TSDecl';

  readonly objectKind = 'TSDeclInterface';

  readonly aliasKind = 'TSDeclTypeAlias';

  readonly propertyNameField = 'key';

  /**
   * @param source - the model and resources the declarations are read from.
   * @param typeScriptNamingService - cases an argument's name as the writer does.
   */
  constructor(
    private readonly source: ITypeScriptDeclarationSource,
    private readonly typeScriptNamingService: TypeScriptNamingService,
  ) {}

  /** {@inheritDoc IDeclarationDialect.toTypeNode} */
  toTypeNode(type: IGeneratedType, resolveReference: ReferenceResolver): ISdkJsonTypeNode {
    const toNode = (part: IGeneratedType): ISdkJsonTypeNode =>
      this.toTypeNode(part, resolveReference);
    const parts = type.parts.map(toNode);
    if (type.kind === GeneratedTypeKind.literal) {
      return { kind: 'TSTypeLiteral', literal: type.literal ?? '' };
    }
    if (type.kind === GeneratedTypeKind.array) {
      return { kind: 'TSTypeArray', elementType: parts[0] };
    }
    if (type.kind === GeneratedTypeKind.map) {
      return { kind: 'TSTypeReference', ident: 'Record', typeParameters: parts };
    }
    if (type.kind === GeneratedTypeKind.object) {
      return { kind: 'TSTypeObject', members: toMemberNodes(type.members, toNode) };
    }
    const variantKind = variantNodeKinds.get(type.kind);
    return variantKind === undefined
      ? this.toNamedNode(type, parts, resolveReference)
      : { kind: variantKind, types: parts };
  }

  /** {@inheritDoc IDeclarationDialect.toMethodFields} */
  toMethodFields(
    { resourcePath }: ILocatedResourceMethod,
    { name, parameters, returns }: IGeneratedMethod,
    toNode: (type: IGeneratedType) => ISdkJsonTypeNode,
  ): Pick<ISdkJsonMethodDeclaration, 'qualified' | 'signature'> {
    const [returned] = returns;
    const location = this.source.locations.find(
      ({ names }) => names.join('.') === resourcePath.join('.'),
    );
    return {
      qualified: ['client', ...(location?.propertyPath ?? []), name].join('.'),
      signature: {
        parameters: toMemberNodes(parameters, toNode),
        returns: returned === undefined ? { kind: 'TSTypeVoid' } : toNode(returned),
      },
    };
  }

  /** {@inheritDoc IDeclarationDialect.listDocumentedParameters} */
  listDocumentedParameters({ parameters }: IGeneratedMethod): readonly IGeneratedMember[] {
    return parameters.filter(({ type }) => type.name !== requestOptionsType);
  }

  /** {@inheritDoc IDeclarationDialect.isParameterArgument} */
  isParameterArgument(argument: IGeneratedMember, parameter: IParameterModel): boolean {
    const { casing } = this.source.model;
    return (
      parameter.isPositional &&
      this.typeScriptNamingService.toParameterName(parameter.name, casing) === argument.name
    );
  }

  /** Writes a scalar or a reference. */
  private toNamedNode(
    type: IGeneratedType,
    parts: readonly ISdkJsonTypeNode[],
    resolveReference: ReferenceResolver,
  ): ISdkJsonTypeNode {
    const name = type.name ?? type.text;
    const scalarKind = scalarKinds.get(name);
    if (scalarKind !== undefined) {
      return { kind: scalarKind };
    }
    const reference = resolveReference(type);
    return {
      kind: 'TSTypeReference',
      ident: name,
      ...(reference === null ? {} : { $ref: reference }),
      ...(parts.length === 0 ? {} : { typeParameters: parts }),
    };
  }
}

/** Writes the members of an object type, or the arguments of a method. */
function toMemberNodes(
  members: readonly IGeneratedMember[],
  toNode: (type: IGeneratedType) => ISdkJsonTypeNode,
): ISdkJsonTypeMember[] {
  return members.map(({ name, isOptional, type }) => ({
    ident: name,
    optional: isOptional,
    type: toNode(type),
  }));
}
