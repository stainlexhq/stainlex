import { PaginationKind } from '@stainlex/sdk-model';

import { pythonImports } from '../constants/python-imports.constant.js';
import {
  noNextPageInfoMethod,
  toNextPageInfoMethod,
  toPageInfoCall,
} from '../constants/python-page-method.constant.js';
import type { IPageKindPurposes } from '../interfaces/i-page-kind-purposes.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonField } from '../interfaces/i-python-field.js';
import type { IPythonPageKindWriter } from '../interfaces/i-python-page-kind-writer.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import type { PythonNamingService } from './python-naming.service.js';

/**
 * Writes a `page_number` page: the page after the current one, requested with the page parameter.
 *
 * @remarks
 * The current page is read in one of three forms:
 * - from the current page field, as 1 when it is missing, until the total page count field is
 *   present and reached (`LP src/llama_cloud/pagination.py:212-234@a1c45653`; H's page,
 *   `H pagination.py:13-37@9be4f05`, honcho-python-core, whose paired config declares the scheme at
 *   `openapi.stainless.yml:136-165@d0fe5dad`, is the same lines); with no total field the stop is
 *   left out;
 * - with no current page field and no total, from the request's page, as 1 when it sent none, the
 *   list ending only on an empty page through the base page's `has_next_page`
 *   (`GP src/gcore/pagination.py:315-329@a64efa11`; `CP src/cloudflare/pagination.py:51-69@528eb8e8`);
 * - with no current page field and a total, the request's page as GP reads it and the total stop as
 *   LP writes it (composed, UNCONFIRMED, PG-7, U-22).
 */
export class PageNumberPageWriter implements IPythonPageKindWriter {
  /** @inheritdoc */
  readonly kind = PaginationKind.pageNumber;

  /** @inheritdoc */
  readonly purposes: IPageKindPurposes = {
    response: ['items', 'current_page_number_field', 'total_page_count_field'],
    request: ['page_number_param', 'max_per_page'],
    next: null,
    previous: null,
  };

  /**
   * @param pythonNamingService - names the current page and total page count fields' members.
   */
  constructor(private readonly pythonNamingService: PythonNamingService) {}

  /**
   * Writes `next_page_info` in the form the scheme's fields select.
   *
   * @param scheme - the scheme: its page parameter, which the config requires of this kind, and its
   *   current page and total page count fields, each optional.
   * @returns the method and its imports.
   */
  renderNextPageInfo(scheme: IPythonPageScheme): IPythonCodeBlock {
    const { pageParamName, currentPageField, totalPageCountField } = scheme;
    if (pageParamName === null) {
      return noNextPageInfoMethod;
    }
    const pageName = currentPageField === null ? 'last_page' : 'current_page';
    const read =
      currentPageField === null
        ? [
            `${pageName} = cast("int | None", self._options.params.get(${JSON.stringify(pageParamName)})) or 1`,
          ]
        : [
            `${pageName} = self.${this.toMember(currentPageField)}`,
            `if ${pageName} is None:`,
            `    ${pageName} = 1`,
          ];
    const stop =
      totalPageCountField === null
        ? []
        : [
            `total_pages = self.${this.toMember(totalPageCountField)}`,
            `if total_pages is not None and ${pageName} >= total_pages:`,
            '    return None',
            '',
          ];
    return toNextPageInfoMethod(
      [...read, '', ...stop, `return ${toPageInfoCall(scheme, pageParamName, `${pageName} + 1`)}`],
      currentPageField === null ? [pythonImports.cast] : [],
    );
  }

  /** A field's Python member name. */
  private toMember(field: IPythonField): string {
    return this.pythonNamingService.toMemberName(field.wireName);
  }
}
