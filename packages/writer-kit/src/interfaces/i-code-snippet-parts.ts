import type { ISdkModel } from '@stainlex/sdk-model';

import type { ILanguageProfile } from '../ports/language-profile.port.js';
import type { ITestValueTypeReader } from '../ports/test-value-type-reader.port.js';
import type { ClientConstructionRenderService } from '../services/client-construction-render.service.js';
import type { MethodCallRenderService } from '../services/method-call-render.service.js';
import type { SnippetValueService } from '../services/snippet-value.service.js';
import type { TestValueFindingService } from '../services/test-value-finding.service.js';
import type { TestValueLiteralService } from '../services/test-value-literal.service.js';

/**
 * What `CodeSnippetService` is built from, for one target (F36, D173).
 */
export interface ICodeSnippetParts {
  /** The target's profile, which writes the snippet. */
  languageProfile: ILanguageProfile;
  /** Renders the call in README form. */
  methodCallRenderService: MethodCallRenderService;
  /** Writes the client's construction in README form. */
  clientConstructionRenderService: ClientConstructionRenderService;
  /** Finds the README example, or derives a required value it does not give. */
  snippetValueService: SnippetValueService;
  /** Words a value no snippet can send as `Test/ValueOmitted`. */
  testValueFindingService: TestValueFindingService;
  /** Writes a derived value as source text. */
  testValueLiteralService: TestValueLiteralService;
  /**
   * Gives the reader of the target's types at a request's position, as its generated tests read them.
   *
   * @param model - the SDK model.
   */
  createTypeReader(model: ISdkModel): ITestValueTypeReader;
}
