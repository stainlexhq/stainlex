import type { ISdkJsonDeclaration } from '../interfaces/i-sdk-json-declaration.js';
import type { ISdkJsonDeclarationRequest } from '../interfaces/i-sdk-json-declaration-request.js';

/**
 * Writes one language's SDKJSON declarations, `decls[<language>]` (F45, D172, D221, E-18).
 *
 * @remarks
 * Reached as the optional `ILanguageProfile.declarationWriter`. One call for the whole SDK, because
 * a declaration names others by path: a method's arguments and responses, a type's fields, and the
 * models either is typed by. The TypeScript, Python and Go writers (M20 task 1570) read their
 * declarations back from the source their SDK writer writes, so the docs cannot say what the SDK
 * does not.
 */
export interface ISdkJsonDeclarationWriter {
  /**
   * Writes the declarations.
   *
   * @param request - the model the target writes, and the methods and models SDKJSON holds.
   * @returns each declaration once, with the path it is keyed by; none for a target that cannot
   *   write the model.
   */
  writeDeclarations(request: ISdkJsonDeclarationRequest): readonly ISdkJsonDeclaration[];
}
