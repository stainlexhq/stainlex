import type { ISdkModel } from '@stainlex/sdk-model';
import type {
  CodeSnippetService,
  ICodeSnippetSet,
  ILocatedResourceMethod,
} from '@stainlex/writer-kit';

import type { IOmittedSnippet } from '../interfaces/i-omitted-snippet.js';

/**
 * Renders a target's snippets for SDKJSON and keeps why each one that was left out was (R-N, F36): the
 * renderer gives the reason beside the missing snippet, and SDKJSON has no place for it.
 */
export class RecordingSnippetRenderer implements Pick<CodeSnippetService, 'renderMethodSnippets'> {
  /** Each cause of each snippet left out, in the order rendered. */
  readonly omissions: IOmittedSnippet[] = [];

  /** How many methods had a snippet to write. */
  methodCount = 0;

  /**
   * @param codeSnippetService - the target's renderer.
   */
  constructor(
    private readonly codeSnippetService: Pick<CodeSnippetService, 'renderMethodSnippets'>,
  ) {}

  /** {@inheritDoc CodeSnippetService.renderMethodSnippets} */
  renderMethodSnippets(model: ISdkModel, located: ILocatedResourceMethod): ICodeSnippetSet | null {
    const set = this.codeSnippetService.renderMethodSnippets(model, located);
    if (set === null) {
      return null;
    }
    this.methodCount += 1;
    if (set.defaultSnippet === null) {
      const method = [...located.resourcePath, located.method.name].join('.');
      const causes = set.warnings.map(({ cause, description }) => cause ?? description);
      this.omissions.push(...[...new Set(causes)].map((cause) => ({ method, cause })));
    }
    return set;
  }
}
