import { PaginationKind } from '@stainlex/sdk-model';

import {
  toNextPageInfoMethod,
  toPageFieldRead,
  toPageFieldVariable,
} from '../constants/python-page-method.constant.js';
import type { IPageKindPurposes } from '../interfaces/i-page-kind-purposes.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonPageField } from '../interfaces/i-python-page-field.js';
import type { IPythonPageKindWriter } from '../interfaces/i-python-page-kind-writer.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';

/**
 * Writes an `offset` page: the start offset plus the items received, sent as the offset parameter.
 *
 * @remarks
 * The start offset is read in one of two forms:
 * - from the request (0 when it sent none, an error when it is no integer), requested while it is
 *   below the total count field (`GP src/gcore/pagination.py:91-116@a64efa11`, task 1326), or, with
 *   no total count field, always, an empty page ending the list through the base page's
 *   `has_next_page` (`GP :435-463`, `OffsetPageCDN`; task 1385);
 * - from `offset_count_start_field`, no next page when it is missing, then requested while below
 *   the total count field, no next page when that is missing
 *   (`LP src/llama_cloud/pagination.py:26-55@a1c45653`, task 1385); with no total count field it is
 *   always requested (composed, UNCONFIRMED, U-47: LP's page has a total).
 *
 * A total nested in a holder stops the list when missing, as LP's does
 * (`GP src/gcore/pagination.py:513-531@a64efa11`, task 1387).
 */
export class OffsetPageWriter implements IPythonPageKindWriter {
  /** @inheritdoc */
  readonly kind = PaginationKind.offset;

  /** @inheritdoc */
  readonly purposes: IPageKindPurposes = {
    response: ['items', 'offset_total_count_field', 'offset_count_start_field', 'max_per_page'],
    request: ['offset_count_param', 'max_per_page'],
    next: null,
    previous: null,
  };

  /**
   * Writes `next_page_info` in the form the scheme's fields select.
   *
   * @param scheme - the scheme: its offset parameter, which the config requires of this kind, and
   *   its start and total count fields, each optional.
   * @returns the method and its imports.
   * @throws Error when the field its kind requires is missing: a broken invariant, not a user error.
   */
  renderNextPageInfo(scheme: IPythonPageScheme): IPythonCodeBlock {
    const { pageParamName, offsetStartField, offsetTotalCountField } = scheme;
    if (pageParamName === null) {
      throw new Error(
        `pagination scheme ${scheme.className}: no offset parameter, which its kind requires`,
      );
    }
    const param = JSON.stringify(pageParamName);
    const read =
      offsetStartField === null
        ? [
            `offset = self._options.params.get(${param}) or 0`,
            'if not isinstance(offset, int):',
            `    raise ValueError(f'Expected ${param} param to be an integer but got {offset}')`,
          ]
        : [
            ...toPageFieldRead('offset', offsetStartField),
            'if offset is None:',
            '    return None  # type: ignore[unreachable]',
          ];
    const request = `PageInfo(params={${param}: current_count})`;
    return toNextPageInfoMethod(
      [
        ...read,
        '',
        'length = len(self._get_page_items())',
        'current_count = offset + length',
        '',
        ...this.renderStop(scheme, offsetTotalCountField, request),
      ],
      [],
    );
  }

  /**
   * The lines after the count: no total requests the next offset; a start field, or a total nested in
   * a holder, stops at a missing or reached total (LP; `GP src/gcore/pagination.py:521-531@a64efa11`,
   * `OffsetPageCDNLogs`); a request read stops at a reached total, a missing one only when it may be
   * missing (GP; F13, UNCONFIRMED: GP's is required).
   */
  private renderStop(
    scheme: IPythonPageScheme,
    totalField: IPythonPageField | null,
    request: string,
  ): string[] {
    if (totalField === null) {
      return [`return ${request}`];
    }
    const total = toPageFieldVariable(totalField);
    const read = toPageFieldRead(total, totalField);
    if (scheme.offsetStartField !== null || totalField.memberPath.length > 1) {
      return [
        ...read,
        `if ${total} is None:`,
        '    return None',
        '',
        `if current_count < ${total}:`,
        `    return ${request}`,
        '',
        'return None',
      ];
    }
    return totalField.isAlwaysPresent
      ? [...read, '', `if current_count < ${total}:`, `    return ${request}`, '', 'return None']
      : [
          ...read,
          '',
          `if ${total} is not None and current_count >= ${total}:`,
          '    return None',
          '',
          `return ${request}`,
        ];
  }
}
