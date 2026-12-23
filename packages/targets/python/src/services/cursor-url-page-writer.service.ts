import { PaginationKind } from '@stainlex/sdk-model';

import { pythonImports } from '../constants/python-imports.constant.js';
import {
  noNextPageInfoMethod,
  toNextPageInfoMethod,
} from '../constants/python-page-method.constant.js';
import type { IPageKindPurposes } from '../interfaces/i-page-kind-purposes.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonPageKindWriter } from '../interfaces/i-python-page-kind-writer.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import type { PythonNamingService } from './python-naming.service.js';

/**
 * Writes a `cursor_url` page: a field holds the next page's full URL, requested as given
 * (`SP src/spotted/pagination.py:15-52@b51a3cc6`, spotted-py's `CursorURLPage`).
 *
 * @remarks
 * The URL field is `Optional[str] = None` as any optional page field is (`SP :16`). Read from the
 * `Link` header (`from_header: Link`), the field is set by the page's `build` from the target whose
 * `rel` is `next` (UNCONFIRMED, PG-1: no Python pin reads a `Link` header; written by analogy with
 * the TypeScript writer's `rel="next"` read).
 */
export class CursorUrlPageWriter implements IPythonPageKindWriter {
  /** @inheritdoc */
  readonly kind = PaginationKind.cursorUrl;

  /** @inheritdoc */
  readonly purposes: IPageKindPurposes = {
    response: ['items', 'has_next_page', 'cursor_url_field'],
    request: ['max_per_page'],
    next: null,
    previous: null,
  };

  /**
   * @param pythonNamingService - names the URL field's member.
   */
  constructor(private readonly pythonNamingService: PythonNamingService) {}

  /**
   * Writes `next_page_info`: `None` when the URL is `None`, else a `PageInfo` with that URL
   * (`SP src/spotted/pagination.py:26-32@b51a3cc6`).
   *
   * @param scheme - the scheme: its URL field, which the config requires of this kind.
   * @returns the method and its imports.
   */
  renderNextPageInfo(scheme: IPythonPageScheme): IPythonCodeBlock {
    const { cursorUrlField } = scheme;
    if (cursorUrlField === null) {
      return noNextPageInfoMethod;
    }
    const urlName = this.pythonNamingService.toMemberName(cursorUrlField.wireName);
    return toNextPageInfoMethod(
      [
        `url = self.${urlName}`,
        'if url is None:',
        '    return None',
        '',
        'return PageInfo(url=httpx.URL(url))',
      ],
      [pythonImports.httpxModule],
    );
  }
}
