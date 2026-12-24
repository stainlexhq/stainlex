import { PaginationKind } from '@stainlex/sdk-model';

import { noNextPageInfoMethod } from '../constants/python-page-method.constant.js';
import type { IPageKindPurposes } from '../interfaces/i-page-kind-purposes.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonPageKindWriter } from '../interfaces/i-python-page-kind-writer.js';

/**
 * Writes a `fake_page` page: a list that is not paginated, so no page follows it
 * (`L pagination.py:98-120@a345491`).
 */
export class FakePageWriter implements IPythonPageKindWriter {
  /** @inheritdoc */
  readonly kind = PaginationKind.fakePage;

  /** @inheritdoc */
  readonly purposes: IPageKindPurposes = {
    response: ['items', 'has_next_page', 'max_per_page'],
    request: ['max_per_page'],
    next: null,
    previous: null,
  };

  /**
   * Writes a `next_page_info` that returns `None` (`L pagination.py:114-120@a345491`).
   *
   * @returns the method, which needs no import.
   */
  renderNextPageInfo(): IPythonCodeBlock {
    return noNextPageInfoMethod;
  }
}
