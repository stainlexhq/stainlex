import { PaginationKind } from '@stainlex/sdk-model';

import {
  noNextPageInfoMethod,
  toNextPageInfoMethod,
  toPageInfoCall,
} from '../constants/python-page-method.constant.js';
import type { IPageKindPurposes } from '../interfaces/i-page-kind-purposes.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonPageKindWriter } from '../interfaces/i-python-page-kind-writer.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import type { PythonNamingService } from './python-naming.service.js';

/**
 * Writes a `page_number` page: the page after its current page field, read as 1 when missing, until
 * its total page count field is reached (`H pagination.py:13-37@9be4f05`, honcho-python-core, whose
 * paired config declares the scheme `page`, `page_number`, at `openapi.stainless.yml:136-165@d0fe5dad`).
 */
export class PageNumberPageWriter implements IPythonPageKindWriter {
  /** @inheritdoc */
  readonly kind = PaginationKind.pageNumber;

  /** @inheritdoc */
  readonly purposes: IPageKindPurposes = {
    response: ['items', 'current_page_number_field', 'total_page_count_field'],
    request: ['page_number_param', 'max_per_page'],
    next: { param: 'page_number_param', field: 'current_page_number_field' },
    previous: null,
  };

  /**
   * @param pythonNamingService - names the total page count field's member.
   */
  constructor(private readonly pythonNamingService: PythonNamingService) {}

  /**
   * Writes `next_page_info` from the current page and the total page count
   * (`H pagination.py:27-37@9be4f05`).
   *
   * @param scheme - the scheme: its current page cursor and its total page count field.
   * @returns the method and its imports.
   */
  renderNextPageInfo(scheme: IPythonPageScheme): IPythonCodeBlock {
    const { next: current, totalPageCountField } = scheme;
    if (current === null || totalPageCountField === null) {
      return noNextPageInfoMethod;
    }
    const totalName = this.pythonNamingService.toMemberName(totalPageCountField.wireName);
    return toNextPageInfoMethod(
      [
        `current_page = self.${current.memberName}`,
        'if current_page is None:',
        '    current_page = 1',
        '',
        `total_pages = self.${totalName}`,
        'if total_pages is not None and current_page >= total_pages:',
        '    return None',
        '',
        `return ${toPageInfoCall(scheme, current, 'current_page + 1')}`,
      ],
      [],
    );
  }
}
