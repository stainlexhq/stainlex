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

import { pythonTarget } from '../constants/python-target.constant.js';
import type { PythonNamingService } from './python-naming.service.js';
import { requestOptionArguments } from './python-source-reader.service.js';

/** The scalars docs-ui has a node for, by the name the source writes (`python.tsx:47-63@5ae2b1f`). */
const scalarKinds: ReadonlyMap<string, string> = new Map([
  ['str', 'PythonTypeString'],
  ['int', 'PythonTypeInt'],
  ['float', 'PythonTypeFloat'],
  ['bool', 'PythonTypeBool'],
  ['Any', 'PythonTypeAny'],
]);

/** The list docs-ui has an array node for; it names any other, such as `Iterable`, by reference. */
const arrayNodeName = 'List';

/**
 * Names the nodes of the Python declarations in SDKJSON (F45, D221, M20 task 1570).
 *
 * @remarks
 * The node set docs-ui reads (docs-platform `packages/docs-ui/src/languages/python.tsx@5ae2b1f`):
 * `Union`, `Optional` and `Literal` are references with their arguments. A call has no `client.`
 * (`video.assets.create`, mux-ts `packages/mcp-server/src/local-docs-search.ts:103@39adf9c`).
 */
export class PythonDeclarationDialectService implements IDeclarationDialect {
  readonly target = pythonTarget;

  readonly declarationPrefix = 'PythonDecl';

  readonly objectKind = 'PythonDeclClass';

  readonly aliasKind = 'PythonDeclType';

  readonly propertyNameField = 'ident';

  /**
   * @param pythonNamingService - names a resource, a method and an argument as the writer does.
   */
  constructor(private readonly pythonNamingService: PythonNamingService) {}

  /** {@inheritDoc IDeclarationDialect.toTypeNode} */
  toTypeNode(type: IGeneratedType, resolveReference: ReferenceResolver): ISdkJsonTypeNode {
    const parts = type.parts.map((part) => this.toTypeNode(part, resolveReference));
    const [first, second] = parts;
    if (type.kind === GeneratedTypeKind.literal) {
      return { kind: 'PythonTypeLiteral', literal: { value: type.literal ?? '' } };
    }
    if (type.kind === GeneratedTypeKind.map) {
      return { kind: 'PythonTypeMap', indexType: first, itemType: second };
    }
    return type.name === arrayNodeName
      ? { kind: 'PythonTypeArray', elementType: first }
      : this.toNamedNode(type, parts, resolveReference);
  }

  /** Writes a scalar, or a reference with its arguments; `X | Y` is `Union` too. */
  private toNamedNode(
    type: IGeneratedType,
    parts: readonly ISdkJsonTypeNode[],
    resolveReference: ReferenceResolver,
  ): ISdkJsonTypeNode {
    const typeName = type.name ?? 'Union';
    const scalarKind = scalarKinds.get(typeName);
    if (scalarKind !== undefined) {
      return { kind: scalarKind };
    }
    const reference = type.kind === GeneratedTypeKind.reference ? resolveReference(type) : null;
    return {
      kind: 'PythonTypeReference',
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
  ): Pick<ISdkJsonMethodDeclaration, 'qualified' | 'parameters' | 'returns'> {
    const [returned] = returns;
    const accessors = resourcePath.map((segment) => this.pythonNamingService.toMemberName(segment));
    return {
      qualified: [...accessors, name].join('.'),
      parameters: parameters.map((parameter) => ({
        ident: parameter.name,
        optional: parameter.isOptional,
        type: toNode(parameter.type),
      })),
      ...(returned === undefined ? {} : { returns: toNode(returned) }),
    };
  }

  /** {@inheritDoc IDeclarationDialect.listDocumentedParameters} */
  listDocumentedParameters({ parameters }: IGeneratedMethod): readonly IGeneratedMember[] {
    // The options come last, after every argument of the endpoint, whatever either is named.
    return parameters.slice(0, -requestOptionArguments.length);
  }

  /** {@inheritDoc IDeclarationDialect.isParameterArgument} */
  isParameterArgument(argument: IGeneratedMember, parameter: IParameterModel): boolean {
    return this.pythonNamingService.toMemberName(parameter.name) === argument.name;
  }
}
