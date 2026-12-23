import { PaginationKind, ParameterLocation } from '@stainlex/sdk-model';

import { pythonImports } from '../constants/python-imports.constant.js';
import {
  indentPythonLines,
  listRequestValueImports,
  toItemProtocolName,
  toNextPageInfoMethod,
  toPageFieldRead,
  toPageInfoCall,
  toRequestValueRead,
} from '../constants/python-page-method.constant.js';
import type { IPageKindPurposes } from '../interfaces/i-page-kind-purposes.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonPageCursor } from '../interfaces/i-python-page-cursor.js';
import type { IPythonPageKindWriter } from '../interfaces/i-python-page-kind-writer.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';

/**
 * Whether the request asked for the previous page: its previous parameter, read from the query
 * (`L pagination.py:38-40@a345491`) or the body, parenthesised there for `not`.
 *
 * @returns the Python expression.
 */
function toBackwardRead(scheme: IPythonPageScheme, previous: IPythonPageCursor): string {
  const read = toRequestValueRead(scheme, `${JSON.stringify(previous.paramName)}, False`);
  return scheme.paramLocation === ParameterLocation.body ? `(${read})` : read;
}

/**
 * Writes a `cursor_id` page: the last or first item's own field is the cursor, read through the
 * item `Protocol` `PaginationFileService` writes beside the page (`L pagination.py:14-16,38-55@a345491`).
 *
 * @remarks
 * A scheme with no previous parameter is that page's forward half only, which no SDK shows alone
 * (UNCONFIRMED).
 */
export class CursorIdPageWriter implements IPythonPageKindWriter {
  /** @inheritdoc */
  readonly kind = PaginationKind.cursorId;

  /** @inheritdoc */
  readonly purposes: IPageKindPurposes = {
    response: ['items', 'has_next_page', 'cursor_item_id', 'max_per_page'],
    request: ['next_cursor_id_param', 'previous_cursor_id_param', 'max_per_page'],
    next: { param: 'next_cursor_id_param', field: 'cursor_item_id' },
    previous: { param: 'previous_cursor_id_param', field: 'cursor_item_id' },
  };

  /**
   * Writes `next_page_info` from the last item, or from the first when the request sent the previous
   * parameter.
   *
   * @param scheme - the scheme: its items field and its cursors.
   * @returns the method and its imports.
   * @throws Error when the field its kind requires is missing: a broken invariant, not a user error.
   */
  renderNextPageInfo(scheme: IPythonPageScheme): IPythonCodeBlock {
    const { itemsName, next, previous } = scheme;
    if (next === null) {
      throw new Error(
        `pagination scheme ${scheme.className}: no next cursor, which resolveScheme requires`,
      );
    }
    const protocol = toItemProtocolName(scheme);
    const toPage = (cursor: IPythonPageCursor, index: string): string[] => {
      const value = `item.${cursor.memberPath.join('.')}`;
      return [
        `item = cast(Any, ${itemsName}[${index}])`,
        `if not isinstance(item, ${protocol}) or ${value} is None:`,
        '    return None',
        '',
        `return ${toPageInfoCall(scheme, cursor.paramName, value)}`,
      ];
    };
    const empty = [
      ...toPageFieldRead(itemsName, scheme.items),
      `if not ${itemsName}:`,
      '    return None',
      '',
    ];
    const body =
      previous === null
        ? [...empty, ...toPage(next, '-1')]
        : [
            `is_forwards = not ${toBackwardRead(scheme, previous)}`,
            '',
            ...empty,
            'if is_forwards:',
            ...indentPythonLines(toPage(next, '-1')),
            'else:',
            ...indentPythonLines(toPage(previous, '0')),
          ];
    return toNextPageInfoMethod(body, [
      pythonImports.any,
      pythonImports.cast,
      ...(previous === null ? [] : listRequestValueImports(scheme)),
    ]);
  }
}
