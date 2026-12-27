import type { IModelDefinition } from '@stainlex/sdk-model';

import type { IGeneratedDeclaration } from '../interfaces/i-generated-declaration.js';
import type { IGeneratedMethod } from '../interfaces/i-generated-method.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';

/**
 * One target's generated SDK source, read back, as `DeclarationTreeService` looks things up in it
 * (F45, M20 task 1570).
 */
export interface IGeneratedSource {
  /**
   * Finds a method as the SDK declares it.
   *
   * @param located - the method and the resources that reach it.
   * @returns the method, or `null` when the target does not write it.
   */
  findMethod(located: ILocatedResourceMethod): IGeneratedMethod | null;
  /**
   * Finds the forms a declared model is written in.
   *
   * @param definition - the model.
   * @returns its response or shared form, then its request form when it has its own; none when the
   *   target does not write it.
   */
  listModelForms(definition: IModelDefinition): readonly IGeneratedDeclaration[];
  /**
   * Finds the declaration a type's name stands for.
   *
   * @param name - the name as written, qualified or not.
   * @param scope - the file that writes it.
   * @returns the declaration, or `null` for a type of the runtime or the language.
   */
  findDeclaration(name: string, scope: string): IGeneratedDeclaration | null;
}
