import type { ISdkModel } from '@stainlex/sdk-model';
import {
  DeclarationTreeService,
  type ISdkJsonDeclaration,
  type ISdkJsonDeclarationRequest,
  type ISdkJsonDeclarationWriter,
} from '@stainlex/writer-kit';

import type { IPythonDeclarationSource } from '../interfaces/i-python-declaration-source.js';
import { PythonDeclarationDialectService } from './python-declaration-dialect.service.js';
import { PythonGeneratedSourceService } from './python-generated-source.service.js';
import type { PythonLayoutService } from './python-layout.service.js';
import type { PythonNamingService } from './python-naming.service.js';
import type { PythonSourceReaderService } from './python-source-reader.service.js';

/**
 * Writes `decls.python` in SDKJSON (F45, D221, M20 task 1570): reads the SDK's own source back and
 * declares each method, argument, response and model as it is written there.
 */
export class PythonDeclarationWriter implements ISdkJsonDeclarationWriter {
  /**
   * @param buildSource - writes the source to read, `PythonWriter.buildDeclarationSource`; a
   *   function, because the writer holds the profile this writer is reached through.
   * @param pythonSourceReaderService - reads the source.
   * @param pythonLayoutService - finds a resource's class and a model's params twin.
   * @param pythonNamingService - finds a method and an argument by the name the writer gives it.
   */
  constructor(
    private readonly buildSource: (model: ISdkModel) => IPythonDeclarationSource | null,
    private readonly pythonSourceReaderService: PythonSourceReaderService,
    private readonly pythonLayoutService: PythonLayoutService,
    private readonly pythonNamingService: PythonNamingService,
  ) {}

  /** {@inheritDoc ISdkJsonDeclarationWriter.writeDeclarations} */
  writeDeclarations(request: ISdkJsonDeclarationRequest): readonly ISdkJsonDeclaration[] {
    const source = this.buildSource(request.model);
    if (source === null) {
      return [];
    }
    const dialect = new PythonDeclarationDialectService(this.pythonNamingService);
    return new DeclarationTreeService(dialect).buildDeclarations(
      request,
      new PythonGeneratedSourceService(
        source,
        this.pythonSourceReaderService.read(source.files),
        this.pythonLayoutService,
        this.pythonNamingService,
      ),
    );
  }
}
