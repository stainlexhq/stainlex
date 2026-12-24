import type { PaginationKind } from '@stainlex/sdk-model';

import type { IPageKindPurposes } from './i-page-kind-purposes.js';
import type { IPythonCodeBlock } from './i-python-code-block.js';
import type { IPythonPageScheme } from './i-python-page-scheme.js';

/**
 * The writer of one pagination kind's Python page: the purposes a scheme of that kind may give its
 * fields, and the page's `next_page_info`. `PaginationSchemeService` chooses one by the scheme's
 * `PaginationKind`; a kind with no writer is refused, as no observed page covers it.
 */
export interface IPythonPageKindWriter {
  /** The kind this writer writes. */
  readonly kind: PaginationKind;
  /** The purposes a scheme of this kind may give its response and request fields, and its cursors. */
  readonly purposes: IPageKindPurposes;
  /**
   * Writes the page's `next_page_info` method.
   *
   * @param scheme - the scheme, already checked and read by `PaginationSchemeService`.
   * @returns the method's lines, unindented, and the imports they need.
   */
  renderNextPageInfo(scheme: IPythonPageScheme): IPythonCodeBlock;
}
