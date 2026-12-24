import { PaginationKind } from '@stainlex/sdk-model';

import {
  indentPythonLines,
  listRequestValueImports,
  toNextPageInfoMethod,
  toPageFieldRead,
  toPageFieldVariable,
  toPageInfoCall,
  toRequestValueRead,
} from '../constants/python-page-method.constant.js';
import type { IPageKindPurposes } from '../interfaces/i-page-kind-purposes.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonPageCursor } from '../interfaces/i-python-page-cursor.js';
import type { IPythonPageKindWriter } from '../interfaces/i-python-page-kind-writer.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';

/**
 * Writes a `cursor` page: a response field holds the next cursor, sent as a request parameter, with
 * a second pair for the previous one (`A pagination.py:13-47,108-113@40155da`, the id and token
 * pages).
 *
 * @remarks
 * `next_page_info` returns `PageInfo(params={<param>: <cursor>})`, `None` for an empty cursor
 * (`A pagination.py:108-113@40155da`), a cursor nested in a holder read through a `None` check at
 * each level (`CP src/cloudflare/pagination.py:154-163,208-218@528eb8e8`); with a previous cursor,
 * it is read first when the request sent the previous parameter (`A pagination.py:35-47@40155da`).
 */
export class CursorPageWriter implements IPythonPageKindWriter {
  /** @inheritdoc */
  readonly kind = PaginationKind.cursor;

  /** @inheritdoc */
  readonly purposes: IPageKindPurposes = {
    response: [
      'items',
      'has_next_page',
      'next_cursor_field',
      'previous_cursor_field',
      'max_per_page',
    ],
    request: ['next_cursor_param', 'previous_cursor_param', 'max_per_page'],
    next: { param: 'next_cursor_param', field: 'next_cursor_field' },
    previous: { param: 'previous_cursor_param', field: 'previous_cursor_field' },
  };

  /**
   * Writes `next_page_info` from the next cursor field, the previous one first when configured.
   *
   * @param scheme - the scheme: its next cursor and its previous one.
   * @returns the method and its imports.
   * @throws Error when the field its kind requires is missing: a broken invariant, not a user error.
   */
  renderNextPageInfo(scheme: IPythonPageScheme): IPythonCodeBlock {
    const { next, previous } = scheme;
    if (next === null) {
      throw new Error(
        `pagination scheme ${scheme.className}: no next cursor, which resolveScheme requires`,
      );
    }
    const toPage = (cursor: IPythonPageCursor): string[] => {
      const value = toPageFieldVariable(cursor);
      return [
        ...toPageFieldRead(value, cursor),
        `if not ${value}:`,
        '    return None',
        '',
        `return ${toPageInfoCall(scheme, cursor.paramName, value)}`,
      ];
    };
    if (previous === null) {
      return toNextPageInfoMethod(toPage(next), []);
    }
    return toNextPageInfoMethod(
      [
        `if ${toRequestValueRead(scheme, JSON.stringify(previous.paramName))}:`,
        ...indentPythonLines(toPage(previous)),
        '',
        ...toPage(next),
      ],
      listRequestValueImports(scheme),
    );
  }
}
