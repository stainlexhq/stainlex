import type { IPythonField } from '../interfaces/i-python-field.js';
import type { IPythonPageCursor } from '../interfaces/i-python-page-cursor.js';

/**
 * Writes the body of an `offset` page's `next_page_info`, unindented: the request's offset (0 when it
 * sent none, an error when it is no integer) plus the items received, requested while it is below the total count field
 * (`GP pagination.py:102-116@a64efa11`, gcore-python, whose required `count` is that field; task
 * 1326). An empty page ends the list before this is read: the base page's `has_next_page` is false
 * with no items. A total count field that may be missing stops the list only when present and
 * reached, as a `page_number` page's total does (F13; UNCONFIRMED: GP's is required).
 *
 * @param offset - the offset parameter, and the total count field as its member.
 * @param totalField - the total count field, whose presence decides the stop line.
 */
export function renderOffsetPageBody(
  offset: IPythonPageCursor,
  totalField: IPythonField,
): string[] {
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
  return [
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
  ];
}
