import type { ISdkJsonDeclarationWriter } from '@stainlex/writer-kit';

import type { GoApiMdService } from '../services/go-api-md.service.js';
import type { GoReadmeService } from '../services/go-readme.service.js';

/** The services `GoLanguageProfile` answers through besides its naming and surface services. */
export interface IGoLanguageProfileParts {
  /** Writes the README's Go sections and the snippets. */
  goReadmeService: GoReadmeService;
  /** Writes the `api.md` entries. */
  goApiMdService: GoApiMdService;
  /** Writes the SDKJSON declarations from the source the writer writes (M20 task 1570). */
  declarationWriter: ISdkJsonDeclarationWriter;
}
