import { type CodeSnippetService, createCodeSnippetService } from '@stainlex/writer-kit';

import { TypePosition } from './enums/type-position.enum.js';
import type { ITypeServices } from './interfaces/i-type-services.js';
import type { TypeScriptLanguageProfile } from './services/typescript.language-profile.js';
import { TypeScriptTestValueTypeReader } from './services/typescript.test-value-type-reader.js';

/**
 * Wires the snippet renderer, which reads example values as the generated tests do (F36, D173).
 *
 * @param languageProfile - the TypeScript language profile.
 * @param typeServices - the type services its values' types are read with.
 * @returns the snippet service.
 */
export function createTypeScriptSnippetService(
  languageProfile: TypeScriptLanguageProfile,
  { typePositionService, composedTypeService }: ITypeServices,
): CodeSnippetService {
  return createCodeSnippetService(
    languageProfile,
    (model) =>
      new TypeScriptTestValueTypeReader(
        typePositionService,
        composedTypeService,
        typePositionService.buildScope(TypePosition.request, model.models),
      ),
  );
}
