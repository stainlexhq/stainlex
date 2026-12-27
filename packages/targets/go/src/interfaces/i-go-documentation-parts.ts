import type { ISdkJsonDeclarationWriter } from '@stainlex/writer-kit';

import type { GoReadmeExampleService } from '../services/go-readme-example.service.js';

/** What the Go language profile documents an SDK's methods with (F34, F45). */
export interface IGoDocumentationParts {
  /** Writes the README's code blocks that call an SDK method. */
  goReadmeExampleService: GoReadmeExampleService;
  /** Writes the SDKJSON declarations from the source the writer writes (M20 task 1570). */
  declarationWriter: ISdkJsonDeclarationWriter;
}
