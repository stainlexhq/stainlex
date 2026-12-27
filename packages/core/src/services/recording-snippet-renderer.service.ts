import type { ISdkModel } from '@stainlex/sdk-model';
import type {
  CodeSnippetService,
  ICodeSnippetSet,
  ILocatedResourceMethod,
} from '@stainlex/writer-kit';

import { SnippetOmissionLog } from './snippet-omission-log.service.js';

/**
 * Renders a target's snippets for SDKJSON and keeps why each one that was left out was (R-N, F36): the
 * renderer gives the reason beside the missing snippet, and SDKJSON has no place for it.
 */
export class RecordingSnippetRenderer implements Pick<CodeSnippetService, 'renderMethodSnippets'> {
  /** What was left out, and why. */
  readonly log = new SnippetOmissionLog();

  /**
   * @param codeSnippetService - the target's renderer.
   */
  constructor(
    private readonly codeSnippetService: Pick<CodeSnippetService, 'renderMethodSnippets'>,
  ) {}

  /** {@inheritDoc CodeSnippetService.renderMethodSnippets} */
  renderMethodSnippets(model: ISdkModel, located: ILocatedResourceMethod): ICodeSnippetSet | null {
    const set = this.codeSnippetService.renderMethodSnippets(model, located);
    if (set !== null) {
      this.log.record(located, set.defaultSnippet !== null, set.warnings);
    }
    return set;
  }
}
