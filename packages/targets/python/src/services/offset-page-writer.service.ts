import { PaginationKind } from '@stainlex/sdk-model';

import {
  noNextPageInfoMethod,
  toNextPageInfoMethod,
} from '../constants/python-page-method.constant.js';
import type { IPageKindPurposes } from '../interfaces/i-page-kind-purposes.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonPageKindWriter } from '../interfaces/i-python-page-kind-writer.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';

/**
 * Writes an `offset` page: the request's offset plus the items received, sent as the offset
 * parameter while it is below the total count field (`GP pagination.py:91-116@a64efa11`,
 * gcore-python, `offset` and `count`; task 1326).
 */
export class OffsetPageWriter implements IPythonPageKindWriter {
  /** @inheritdoc */
  readonly kind = PaginationKind.offset;

  /** @inheritdoc */
  readonly purposes: IPageKindPurposes = {
    response: ['items', 'offset_total_count_field'],
    request: ['offset_count_param', 'max_per_page'],
    next: { param: 'offset_count_param', field: 'offset_total_count_field' },
    previous: null,
  };

  /**
   * Writes `next_page_info`: the request's offset (0 when it sent none, an error when it is no
   * integer) plus the items received, requested while it is below the total count field
   * (`GP pagination.py:102-116@a64efa11`, whose required `count` is that field). An empty page ends
   * the list before this is read: the base page's `has_next_page` is false with no items. A total
   * count field that may be missing stops the list only when present and reached, as a
   * `page_number` page's total does (F13; UNCONFIRMED: GP's is required).
   *
   * @param scheme - the scheme: the offset parameter, with the total count field as its member.
   * @returns the method and its imports.
   */
  renderNextPageInfo(scheme: IPythonPageScheme): IPythonCodeBlock {
    const { next: offset, offsetTotalCountField: totalField } = scheme;
    if (offset === null || totalField === null) {
      return noNextPageInfoMethod;
    }
    const param = JSON.stringify(offset.paramName);
    const total = offset.memberName;
    const isAlwaysPresent = totalField.isRequired && !totalField.type.isNullable;
    const stop = isAlwaysPresent
      ? [
          `if current_count < ${total}:`,
          `    return PageInfo(params={${param}: current_count})`,
          '',
          'return None',
        ]
      : [
          `if ${total} is not None and current_count >= ${total}:`,
          '    return None',
          '',
          `return PageInfo(params={${param}: current_count})`,
        ];
    return toNextPageInfoMethod(
      [
        `offset = self._options.params.get(${param}) or 0`,
        'if not isinstance(offset, int):',
        `    raise ValueError(f'Expected ${param} param to be an integer but got {offset}')`,
        '',
        'length = len(self._get_page_items())',
        'current_count = offset + length',
        '',
        `${total} = self.${total}`,
        '',
        ...stop,
      ],
      [],
    );
  }
}
