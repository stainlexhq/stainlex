import type { IParameterModel } from '@stainlex/sdk-model';
import {
  GeneratedTypeKind,
  type IDeclarationDialect,
  type IGeneratedMember,
  type IGeneratedMethod,
  type IGeneratedType,
  type ILocatedResourceMethod,
  type ISdkJsonMethodDeclaration,
  type ISdkJsonTypeNode,
  type ReferenceResolver,
} from '@stainlex/writer-kit';

import { goTarget } from '../constants/go-target.constant.js';
import type { IGoNamingContext } from '../interfaces/i-go-naming-context.js';
import type { GoNamingService } from './go-naming.service.js';

/** The types of the arguments every method takes, which no page documents. */
const requestArgumentTypes: readonly string[] = ['context.Context', '...option.RequestOption'];

/** The scalars docs-ui has a node for, by the name the source writes (`go.tsx:15-22@5ae2b1f`). */
const scalarKinds: ReadonlyMap<string, string> = new Map([
  ['string', 'GoTypeString'],
  ['int64', 'GoTypeInt'],
  ['float64', 'GoTypeFloat'],
  ['bool', 'GoTypeBool'],
  ['any', 'GoTypeAny'],
  ['interface{}', 'GoTypeAny'],
  ['error', 'GoTypeError'],
]);

/**
 * Names the nodes of the Go declarations in SDKJSON (F45, D221, M20 task 1570).
 *
 * @remarks
 * The node set docs-ui reads (docs-platform `packages/docs-ui/src/languages/go.tsx@5ae2b1f`). A call
 * is `client.Video.Assets.New` (mux-ts `packages/mcp-server/src/local-docs-search.ts@39adf9c`).
 */
export class GoDeclarationDialectService implements IDeclarationDialect {
  readonly target = goTarget;

  readonly declarationPrefix = 'GoDecl';

  readonly objectKind = 'GoDeclType';

  readonly aliasKind = 'GoDeclTypeAlias';

  readonly propertyNameField = 'ident';

  /**
   * @param goNamingService - names a resource's field and an argument as the writer does.
   * @param namingContext - the surface and casing the SDK is written with.
   */
  constructor(
    private readonly goNamingService: GoNamingService,
    private readonly namingContext: IGoNamingContext,
  ) {}

  /** {@inheritDoc IDeclarationDialect.toTypeNode} */
  toTypeNode(type: IGeneratedType, resolveReference: ReferenceResolver): ISdkJsonTypeNode {
    const parts = type.parts.map((part) => this.toTypeNode(part, resolveReference));
    const [first, second] = parts;
    if (type.kind === GeneratedTypeKind.array) {
      return { kind: 'GoTypeArray', elementType: first };
    }
    if (type.kind === GeneratedTypeKind.pointer) {
      return { kind: 'GoTypePointer', inner: first };
    }
    if (type.kind === GeneratedTypeKind.map) {
      return { kind: 'GoTypeMap', indexType: first, itemType: second };
    }
    const typeName = type.name ?? type.text;
    const scalarKind = scalarKinds.get(typeName);
    if (scalarKind !== undefined) {
      return { kind: scalarKind };
    }
    const reference = resolveReference(type);
    return {
      kind: 'GoTypeReference',
      typeName,
      ...(reference === null ? {} : { $ref: reference }),
      ...(parts.length === 0 ? {} : { typeParameters: parts }),
    };
  }

  /** {@inheritDoc IDeclarationDialect.toMethodFields} */
  toMethodFields(
    { resourcePath }: ILocatedResourceMethod,
    { name, parameters, returns }: IGeneratedMethod,
    toNode: (type: IGeneratedType) => ISdkJsonTypeNode,
  ): Pick<ISdkJsonMethodDeclaration, 'qualified' | 'parameters' | 'returnType'> {
    const services = resourcePath.map((segment) =>
      this.goNamingService.toExportedName(segment, this.namingContext),
    );
    return {
      qualified: ['client', ...services, name].join('.'),
      parameters: parameters.map((parameter) => ({
        ident: parameter.name,
        optional: parameter.isOptional,
        type: toNode(parameter.type),
      })),
      returnType: returns.map(toNode),
    };
  }

  /** {@inheritDoc IDeclarationDialect.listDocumentedParameters} */
  listDocumentedParameters({ parameters }: IGeneratedMethod): readonly IGeneratedMember[] {
    return parameters.filter(({ type }) => !requestArgumentTypes.includes(type.text));
  }

  /** {@inheritDoc IDeclarationDialect.isParameterArgument} */
  isParameterArgument(argument: IGeneratedMember, parameter: IParameterModel): boolean {
    return (
      parameter.isPositional &&
      this.goNamingService.toLocalName(parameter.name, this.namingContext) === argument.name
    );
  }
}
