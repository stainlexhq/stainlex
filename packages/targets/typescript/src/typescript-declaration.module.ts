import { TypeScriptDeclarationWriter } from './services/typescript-declaration.writer.js';
import type { TypeScriptNamingService } from './services/typescript-naming.service.js';
import { TypeScriptSourceReaderService } from './services/typescript-source-reader.service.js';
import { TypeScriptTypeReaderService } from './services/typescript-type-reader.service.js';
import type { TypeScriptWriter } from './services/typescript.writer.js';

/**
 * Wires the SDKJSON declaration writer (F45, M20 task 1570).
 *
 * @param typeScriptNamingService - finds a method and an argument by the name the writer gives it.
 * @param getWriter - gives the TypeScript writer, whose source is read; a function, because the
 *   writer is built with the profile this writer is reached through.
 * @returns the declaration writer.
 */
export function createDeclarationWriter(
  typeScriptNamingService: TypeScriptNamingService,
  getWriter: () => TypeScriptWriter,
): TypeScriptDeclarationWriter {
  return new TypeScriptDeclarationWriter(
    (model) => getWriter().buildDeclarationSource(model),
    new TypeScriptSourceReaderService(new TypeScriptTypeReaderService()),
    typeScriptNamingService,
  );
}
