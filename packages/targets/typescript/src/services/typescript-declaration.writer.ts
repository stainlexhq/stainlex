import type { ISdkModel } from '@stainlex/sdk-model';
import {
  DeclarationTreeService,
  type ISdkJsonDeclaration,
  type ISdkJsonDeclarationRequest,
  type ISdkJsonDeclarationWriter,
} from '@stainlex/writer-kit';

import type { ITypeScriptDeclarationSource } from '../interfaces/i-typescript-declaration-source.js';
import { TypeScriptDeclarationDialectService } from './typescript-declaration-dialect.service.js';
import { TypeScriptGeneratedSourceService } from './typescript-generated-source.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';
import type { TypeScriptSourceReaderService } from './typescript-source-reader.service.js';

/**
 * Writes `decls.typescript` in SDKJSON (F45, D221, M20 task 1570): reads the SDK's own source back
 * and declares each method, argument, response and model as it is written there.
 */
export class TypeScriptDeclarationWriter implements ISdkJsonDeclarationWriter {
  /**
   * @param buildSource - writes the source to read, `TypeScriptWriter.buildDeclarationSource`; a
   *   function, because the writer holds the profile this writer is reached through.
   * @param typeScriptSourceReaderService - reads the source.
   * @param typeScriptNamingService - finds a method and an argument by the name the writer gives it.
   */
  constructor(
    private readonly buildSource: (model: ISdkModel) => ITypeScriptDeclarationSource | null,
    private readonly typeScriptSourceReaderService: TypeScriptSourceReaderService,
    private readonly typeScriptNamingService: TypeScriptNamingService,
  ) {}

  /** {@inheritDoc ISdkJsonDeclarationWriter.writeDeclarations} */
  writeDeclarations(request: ISdkJsonDeclarationRequest): readonly ISdkJsonDeclaration[] {
    const source = this.buildSource(request.model);
    if (source === null) {
      return [];
    }
    const dialect = new TypeScriptDeclarationDialectService(source, this.typeScriptNamingService);
    return new DeclarationTreeService(dialect).buildDeclarations(
      request,
      new TypeScriptGeneratedSourceService(
        source,
        this.typeScriptSourceReaderService.read(source.files),
        this.typeScriptNamingService,
      ),
    );
  }
}
