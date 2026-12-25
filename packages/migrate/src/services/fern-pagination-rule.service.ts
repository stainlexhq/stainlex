import { type IJsonObject, isJsonObject, type JsonValue } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { IFernPaginationFields } from '../interfaces/i-fern-pagination-fields.js';
import type { IFernPaginationShape } from '../interfaces/i-fern-pagination-shape.js';
import { importStandardFixes } from '../constants/import-standard-fixes.constant.js';
import { reportNoEquivalent, reportPartialMapping } from './import-finding.js';

const paginationProperty = 'x-stainless-pagination-property';
const paginationSource =
  'Fern x-fern-pagination (https://buildwithfern.com/learn/api-definitions/openapi/extensions/pagination, retrieved 2026-12-24)';
/** A single-segment path: `$request.cursor` or `$response.next`. */
const fieldPath = /^\$(request|response)\.([A-Za-z0-9_-]+)$/;

/**
 * Turns an `x-fern-pagination` value into a `pagination` scheme and the method's `paginated`
 * (M19 task 1518, from-fern §2).
 *
 * @remarks
 * - Cursor pagination (`cursor`, `next_cursor`, `results`) is a `cursor` scheme; `next_uri` is a
 *   `cursor_url` scheme. Fern's docs show `offset` with a page number, and a `step` for a real
 *   offset: with a `step` it is an `offset` scheme, without one a `page_number` scheme (UNCONFIRMED
 *   that every Fern `offset` without a `step` counts pages). `step` has no purpose in F13, so it is
 *   reported.
 * - `next_path` and any nested path (`$response.a.b`) have no F13 purpose: `Import/NoEquivalent`,
 *   and the method is not paginated.
 * - A scheme's name is made from its type and its fields, so equal shapes share a name and the
 *   engine's shape dedup keeps one scheme (task 1514).
 */
export class FernPaginationRuleService {
  /**
   * Converts one operation's `x-fern-pagination`.
   *
   * @param value - the extension's value.
   * @param pointer - the operation's JSON pointer.
   * @param collector - receives `Import/NoEquivalent` and `Import/PartialMapping`.
   * @returns the scheme and the method's `paginated`, or nothing when the shape cannot map.
   */
  public convert(
    value: JsonValue,
    pointer: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const fields = this.readFields(value, pointer, collector);
    const scheme = fields === null ? null : this.toScheme(fields, pointer, collector);
    const name = scheme?.name;
    if (scheme === null || typeof name !== 'string') {
      return [];
    }
    return [
      { keyPath: ['pagination'], value: scheme },
      { keyPath: ['$method', 'paginated'], value: name },
    ];
  }

  /** The named fields, each reduced to its property name; `null` (with the finding) when one cannot be. */
  private readFields(
    value: JsonValue,
    pointer: string,
    collector: DiagnosticCollector,
  ): IFernPaginationFields | null {
    if (!isJsonObject(value)) {
      this.refuse('the value is not a mapping', pointer, collector);
      return null;
    }
    const unreadable: string[] = [];
    const read = (key: string, side: 'request' | 'response'): string | null => {
      const raw = value[key];
      if (typeof raw !== 'string') {
        return null;
      }
      const property = this.toProperty(raw, side);
      if (property === null) {
        unreadable.push(key);
      }
      return property;
    };
    const fields: IFernPaginationFields = {
      cursor: read('cursor', 'request'),
      nextCursor: read('next_cursor', 'response'),
      offset: read('offset', 'request'),
      step: read('step', 'request'),
      results: read('results', 'response'),
      hasNextPage: read('has-next-page', 'response'),
      nextUri: read('next_uri', 'response'),
      nextPath: read('next_path', 'response'),
    };
    if (unreadable.length > 0) {
      this.refuse(
        `${unreadable.map((key) => `\`${key}\``).join(', ')} is not a single \`$request.<name>\` or \`$response.<name>\` property`,
        pointer,
        collector,
      );
      return null;
    }
    return fields;
  }

  /** The property name of a single-segment `$request.<name>` or `$response.<name>` path, or `null`. */
  private toProperty(path: string, side: 'request' | 'response'): string | null {
    const match = fieldPath.exec(path);
    return match !== null && match[1] === side ? (match[2] ?? null) : null;
  }

  /** The scheme the fields make, or `null` (with the finding) when they make none. */
  private toScheme(
    fields: IFernPaginationFields,
    pointer: string,
    collector: DiagnosticCollector,
  ): IJsonObject | null {
    const problem = this.describeProblem(fields);
    const shape = problem === null ? this.toShape(fields) : null;
    const { results } = fields;
    if (problem !== null || shape === null || results === null) {
      this.refuse(
        problem ?? 'its keys name neither a cursor, a next URI nor an offset',
        pointer,
        collector,
      );
      return null;
    }
    if (shape.type === 'offset' && fields.step !== null) {
      this.reportStep(fields.step, pointer, collector);
    }
    const items = this.toItems(results, fields.hasNextPage);
    return this.build(shape.type, shape.request, { ...items, ...shape.response });
  }

  /** The response fields every scheme has: the items, and the has-next-page boolean when named. */
  private toItems(results: string, hasNextPage: string | null): IJsonObject {
    return {
      [results]: this.fragment('array', 'items'),
      ...(hasNextPage === null ? {} : { [hasNextPage]: this.fragment('boolean', 'has_next_page') }),
    };
  }

  /** Why the fields cannot make a scheme at all, or `null`. */
  private describeProblem(fields: IFernPaginationFields): string | null {
    if (fields.nextPath !== null) {
      return '`next_path` has no F13 purpose';
    }
    return fields.results === null ? 'it names no `results`, so there are no items to page' : null;
  }

  /**
   * The page type and the request and response fields that are particular to it. `offset` with a
   * `step` is an offset scheme; without one, a page-number scheme.
   */
  private toShape(fields: IFernPaginationFields): IFernPaginationShape | null {
    const { cursor, nextCursor, nextUri, offset, step } = fields;
    if (cursor !== null && nextCursor !== null) {
      return {
        type: 'cursor',
        request: { [cursor]: this.fragment('string', 'next_cursor_param') },
        response: { [nextCursor]: this.fragment('string', 'next_cursor_field') },
      };
    }
    if (nextUri !== null) {
      return {
        type: 'cursor_url',
        request: {},
        response: { [nextUri]: this.fragment('string', 'cursor_url_field') },
      };
    }
    if (offset !== null) {
      const isOffset = step !== null;
      return {
        type: isOffset ? 'offset' : 'page_number',
        request: {
          [offset]: this.fragment('integer', isOffset ? 'offset_count_param' : 'page_number_param'),
        },
        response: {},
      };
    }
    return null;
  }

  /** Warns that the page size parameter has no F13 purpose. */
  private reportStep(step: string, pointer: string, collector: DiagnosticCollector): void {
    reportPartialMapping(
      collector,
      `The page size parameter \`${step}\` (\`step\`) has no F13 purpose and is not carried (spec ${pointer})`,
      importStandardFixes.partialMapping,
      paginationSource,
    );
  }

  /** The scheme, named from its type and fields so equal shapes share a name. */
  private build(type: string, request: IJsonObject, response: IJsonObject): IJsonObject {
    const names = Object.keys(request).concat(Object.keys(response));
    return { name: `fern_${type}_${names.join('_')}`, type, request, response };
  }

  /** A schema fragment of a field with its pagination purpose. */
  private fragment(type: string, purpose: string): IJsonObject {
    return { type, [paginationProperty]: { purpose } };
  }

  /** Reports that the pagination cannot be imported. */
  private refuse(why: string, pointer: string, collector: DiagnosticCollector): void {
    reportNoEquivalent(collector, {
      message: `The pagination cannot be imported: ${why}, so the method is not paginated (spec ${pointer})`,
      fix: 'Add a pagination scheme and `paginated` by hand (F13).',
      reason: paginationSource,
    });
  }
}
