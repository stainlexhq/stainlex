import type { TypeReference } from '@stainlex/sdk-model';

import type { IDocumentedField } from './i-documented-field.js';
import type { IGeneratedDeclaration } from './i-generated-declaration.js';
import type { IGeneratedType } from './i-generated-type.js';

/**
 * One place in the declaration tree: a generated type, and what the SDK model says of it (F45, M20
 * task 1570).
 */
export interface IDeclarationNode {
  /** The path the type's children are declared below. */
  path: string;
  /** The type as the source writes it. */
  type: IGeneratedType;
  /** The SDK model's type of the same place, or `null` when it gives none. */
  reference: TypeReference | null;
  /**
   * The SDK model's fields of the type, when they are not `reference`'s own: a method's parameters,
   * for its params type; else `null`.
   */
  fields: readonly IDocumentedField[] | null;
  /** The file that writes the type. */
  scope: string;
  /** The declarations being walked, so a type that holds itself ends. */
  trail: readonly IGeneratedDeclaration[];
}
