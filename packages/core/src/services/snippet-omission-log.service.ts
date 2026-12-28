import type { ILocatedResourceMethod, ITargetWarning } from '@stainlex/writer-kit';

import type { IOmittedSnippet } from '../interfaces/i-omitted-snippet.js';

/** Keeps why the snippets of one language were left out while SDKJSON is built (R-N, F36). */
export class SnippetOmissionLog {
  /** Each cause of each snippet left out, in the order rendered. */
  readonly omissions: IOmittedSnippet[] = [];

  /** How many methods had a snippet to write. */
  methodCount = 0;

  /**
   * Records one method that has a snippet to write.
   *
   * @param located - the method and the resources that reach it.
   * @param isWritten - whether the snippet was written.
   * @param warnings - why it was not.
   */
  record(
    located: ILocatedResourceMethod,
    isWritten: boolean,
    warnings: readonly ITargetWarning[],
  ): void {
    this.methodCount += 1;
    if (!isWritten) {
      const method = [...located.resourcePath, located.method.name].join('.');
      const causes = new Set(warnings.map(({ cause, description }) => cause ?? description));
      this.omissions.push(...[...causes].map((cause) => ({ method, cause })));
    }
  }
}
