import type { IParameterModel } from '@stainlex/sdk-model';

import type { IGeneratedMember } from '../interfaces/i-generated-member.js';
import type { IGeneratedMethod } from '../interfaces/i-generated-method.js';
import type { IGeneratedType } from '../interfaces/i-generated-type.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import type { ISdkJsonMethodDeclaration } from '../interfaces/i-sdk-json-method-declaration.js';
import type { ISdkJsonTypeNode } from '../interfaces/i-sdk-json-type-node.js';

/** Finds the path a reference's declaration is keyed by, or `null` when SDKJSON does not declare it. */
export type ReferenceResolver = (type: IGeneratedType) => string | null;

/**
 * How one language names the nodes of its SDKJSON declarations (F45, D221, M20 task 1570).
 */
export interface IDeclarationDialect {
  /** The target, whose deprecation message a field takes. */
  readonly target: string;
  /** What every declaration kind starts with: `TSDecl`, `PythonDecl`, `GoDecl`. */
  readonly declarationPrefix: string;
  /** The kind of a type with fields: `TSDeclInterface`, `PythonDeclClass`, `GoDeclType`. */
  readonly objectKind: string;
  /** The kind of any other named type: `TSDeclTypeAlias`, `PythonDeclType`, `GoDeclTypeAlias`. */
  readonly aliasKind: string;
  /** The field a property's name is written in: `key` for TypeScript, else `ident`. */
  readonly propertyNameField: 'key' | 'ident';
  /**
   * Writes a type as the language's node.
   *
   * @param type - the type.
   * @param resolveReference - finds the declaration a reference names.
   * @returns the node.
   */
  toTypeNode(type: IGeneratedType, resolveReference: ReferenceResolver): ISdkJsonTypeNode;
  /**
   * Writes the parts of a method's declaration that are the language's own: its call and signature.
   *
   * @param located - the method and the resources that reach it.
   * @param method - the method as the SDK declares it.
   * @param toNode - writes a type of the signature.
   * @returns the call, then the signature's fields.
   */
  toMethodFields(
    located: ILocatedResourceMethod,
    method: IGeneratedMethod,
    toNode: (type: IGeneratedType) => ISdkJsonTypeNode,
  ): Pick<
    ISdkJsonMethodDeclaration,
    'qualified' | 'signature' | 'parameters' | 'returns' | 'returnType'
  >;
  /**
   * Lists the arguments a page documents: every one but the request options.
   *
   * @param method - the method as the SDK declares it.
   * @returns the arguments, in order.
   */
  listDocumentedParameters(method: IGeneratedMethod): readonly IGeneratedMember[];
  /**
   * Says whether an argument is the one the SDK model's parameter becomes.
   *
   * @param argument - the argument as the SDK declares it.
   * @param parameter - the parameter.
   * @returns whether they are the same.
   */
  isParameterArgument(argument: IGeneratedMember, parameter: IParameterModel): boolean;
}
