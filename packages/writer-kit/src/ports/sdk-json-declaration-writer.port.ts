import type { IModelDefinition, ISdkModel } from '@stainlex/sdk-model';

import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import type { ISdkJsonDeclaration } from '../interfaces/i-sdk-json-declaration.js';

/**
 * Writes one language's SDKJSON declarations, `decls[<language>][<stainlessPath>]` (F45, D172, E-18).
 *
 * @remarks
 * Reached as the optional `ILanguageProfile.declarationWriter`. M8 ships no implementation, so every
 * language's `decls` is `{}`; M20 task 1570 writes the TypeScript, Python and Go ones from the same
 * profile and naming services that write the SDK, so the docs page matches the code.
 */
export interface ISdkJsonDeclarationWriter {
  /**
   * Writes a method's declaration.
   *
   * @param model - the SDK model.
   * @param located - the method and the resources that reach it.
   * @param stainlessPath - the path the declaration is keyed by.
   * @returns the declaration.
   */
  writeMethodDeclaration(
    model: ISdkModel,
    located: ILocatedResourceMethod,
    stainlessPath: string,
  ): ISdkJsonDeclaration;
  /**
   * Writes a model's declaration.
   *
   * @param model - the SDK model.
   * @param definition - the model.
   * @param stainlessPath - the path the declaration is keyed by.
   * @returns the declaration.
   */
  writeModelDeclaration(
    model: ISdkModel,
    definition: IModelDefinition,
    stainlessPath: string,
  ): ISdkJsonDeclaration;
}
