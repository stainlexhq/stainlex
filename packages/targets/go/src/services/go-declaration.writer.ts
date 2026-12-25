import type { ISdkModel } from '@stainlex/sdk-model';
import {
  DeclarationTreeService,
  type ISdkJsonDeclaration,
  type ISdkJsonDeclarationRequest,
  type ISdkJsonDeclarationWriter,
} from '@stainlex/writer-kit';

import type { IGoDeclarationSource } from '../interfaces/i-go-declaration-source.js';
import { GoDeclarationDialectService } from './go-declaration-dialect.service.js';
import { GoGeneratedSourceService } from './go-generated-source.service.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoSourceReaderService } from './go-source-reader.service.js';

/**
 * Writes `decls.go` in SDKJSON (F45, D221, M20 task 1570): reads the SDK's own source back and
 * declares each method, argument, response and model as it is written there, on either surface.
 */
export class GoDeclarationWriter implements ISdkJsonDeclarationWriter {
  /**
   * @param buildSource - writes the source to read, `GoWriter.buildDeclarationSource`; a function,
   *   because the writer holds the profile this writer is reached through.
   * @param goSourceReaderService - reads the source.
   * @param goNamingService - finds a method and an argument by the name the writer gives it.
   */
  constructor(
    private readonly buildSource: (model: ISdkModel) => IGoDeclarationSource | null,
    private readonly goSourceReaderService: GoSourceReaderService,
    private readonly goNamingService: GoNamingService,
  ) {}

  /** {@inheritDoc ISdkJsonDeclarationWriter.writeDeclarations} */
  writeDeclarations(request: ISdkJsonDeclarationRequest): readonly ISdkJsonDeclaration[] {
    const source = this.buildSource(request.model);
    if (source === null) {
      return [];
    }
    const dialect = new GoDeclarationDialectService(
      this.goNamingService,
      source.context.namingContext,
    );
    return new DeclarationTreeService(dialect).buildDeclarations(
      request,
      new GoGeneratedSourceService(
        source,
        this.goSourceReaderService.read(source.files),
        this.goNamingService,
      ),
    );
  }
}
