import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { IPaginationSchemeModel, ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestTypesServices,
  withPythonPackage,
  formatPythonSource,
} from './python-fixture.spec-support.js';

const paginationFixtureDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/pagination/', import.meta.url),
);

/** GP `pagination.py` at `a64efa11` (gcore-python), when the pinned source is cached (`pnpm reference:fetch`). */
const pinnedOffsetPagination = fileURLToPath(
  new URL(
    '../../../../../test/reference/.cache/gcore-python-a64efa11-source/src/gcore/pagination.py',
    import.meta.url,
  ),
);

/** LP `pagination.py` at `a1c45653` (llama-parse-py), when the pinned source is cached (`pnpm reference:fetch`). */
const pinnedPageNumberPagination = fileURLToPath(
  new URL(
    '../../../../../test/reference/.cache/llama-parse-py-a1c45653-source/src/llama_cloud/pagination.py',
    import.meta.url,
  ),
);

/** Finds one scheme of the conformance `pagination` fixture by its configured name. */
function requireScheme(model: ISdkModel, name: string): IPaginationSchemeModel {
  const scheme = model.paginationSchemes.find((candidate) => candidate.name === name);
  if (scheme === undefined) {
    throw new Error(`the fixture has no scheme ${name}`);
  }
  return scheme;
}

describe('PaginationFileService against the pinned page_number and offset pages (tasks 1326, 1384, 1385)', () => {
  const { paginationFileService } = createTestTypesServices();
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildFixtureModel(paginationFixtureDirectory, ['python']);
  });

  /**
   * The fixture's `numbered_page` with its response fields replaced, the items renamed.
   *
   * @param itemsName - the items field's wire name.
   * @param pageFields - the current page and total fields to keep, by purpose, each with its wire name.
   * @returns the scheme.
   */
  function toNumberedScheme(
    itemsName: string,
    pageFields: ReadonlyArray<readonly [string, string]>,
  ): IPaginationSchemeModel {
    const numbered = requireScheme(model, 'numbered_page');
    const [items, totalPages] = numbered.responseProperties;
    if (items === undefined || totalPages === undefined) {
      throw new Error('numbered_page has data and total_pages');
    }
    return {
      ...numbered,
      responseProperties: [
        { ...items, wireName: itemsName, path: [itemsName] },
        ...pageFields.map(([purpose, wireName]) => ({
          ...totalPages,
          wireName,
          path: [wireName],
          paginationPurpose: purpose,
        })),
      ],
    };
  }

  /** Writes one scheme, formatted, as lines. */
  async function writeSchemeLines(scheme: IPaginationSchemeModel): Promise<string[]> {
    const file = paginationFileService.buildPaginationFile(
      withPythonPackage({ ...model, paginationSchemes: [scheme] }, 'acme'),
    );
    return (file === null ? '' : await formatPythonSource(file)).split('\n');
  }

  it.skipIf(!existsSync(pinnedOffsetPagination))(
    'gcore-python-a64efa11: writes a page_number scheme with no page field as GP does: the request page plus one, an empty page ending the list (GP pagination.py:315-329@a64efa11)',
    async () => {
      const written = await writeSchemeLines(toNumberedScheme('results', []));
      const pinned = readFileSync(pinnedOffsetPagination, 'utf8').split('\n');
      const start = written.findIndex((line) => line.startsWith('class SyncNumberedPage'));

      expect(written.slice(start + 1, start + 15)).toEqual(pinned.slice(315, 329));
      expect(written).toContain('from typing import List, Generic, TypeVar, Optional, cast');
    },
  );

  it.skipIf(!existsSync(pinnedPageNumberPagination))(
    'llama-parse-py-a1c45653: writes a page_number scheme with a current page and an optional total as LP does (LP pagination.py:212-234@a1c45653)',
    async () => {
      const written = await writeSchemeLines(
        toNumberedScheme('items', [
          ['current_page_number_field', 'page'],
          ['total_page_count_field', 'pages'],
        ]),
      );
      const pinned = readFileSync(pinnedPageNumberPagination, 'utf8').split('\n');
      const start = written.findIndex((line) => line.startsWith('class SyncNumberedPage'));

      expect(written.slice(start + 1, start + 23)).toEqual(pinned.slice(212, 234));
    },
  );

  it('writes a page_number scheme with a current page field and no total to page on until an empty page (LP form, no total stop)', async () => {
    const source = (
      await writeSchemeLines(toNumberedScheme('data', [['current_page_number_field', 'page']]))
    ).join('\n');

    expect(source).toContain(
      '        current_page = self.page\n        if current_page is None:\n            current_page = 1\n\n        return PageInfo(params={"page": current_page + 1})\n',
    );
    expect(source).not.toContain('total_pages');
  });

  /**
   * The fixture's `offset_page` as GP declares its page: items `results`, a required total `count`.
   *
   * @returns the scheme.
   */
  function toGcoreOffsetScheme(): IPaginationSchemeModel {
    const offset = requireScheme(model, 'offset_page');
    const [items, total] = offset.responseProperties;
    if (items === undefined || total === undefined) {
      throw new Error('offset_page has data and total');
    }
    return {
      ...offset,
      responseProperties: [
        { ...items, wireName: 'results', path: ['results'] },
        { ...total, wireName: 'count', path: ['count'], isRequired: true },
      ],
    };
  }

  it.skipIf(!existsSync(pinnedOffsetPagination))(
    'gcore-python-a64efa11: writes an offset scheme with a required total as GP does: the request offset plus the items, while below the total (GP pagination.py:91-144@a64efa11)',
    async () => {
      const file = paginationFileService.buildPaginationFile(
        withPythonPackage({ ...model, paginationSchemes: [toGcoreOffsetScheme()] }, 'acme'),
      );
      const written = (file === null ? '' : await formatPythonSource(file)).split('\n');
      const pinned = readFileSync(pinnedOffsetPagination, 'utf8').split('\n');
      const start = written.findIndex((line) => line.startsWith('class SyncOffsetPage'));

      expect(written.slice(start, start + 54)).toEqual(pinned.slice(90, 144));
    },
  );

  /**
   * The fixture's `offset_page` with its response fields replaced, the items renamed.
   *
   * @param itemsName - the items field's wire name.
   * @param offsetFields - the total and start fields to keep, by purpose, each with its wire name.
   * @returns the scheme.
   */
  function toOffsetScheme(
    itemsName: string,
    offsetFields: ReadonlyArray<readonly [string, string]>,
  ): IPaginationSchemeModel {
    const offset = requireScheme(model, 'offset_page');
    const [items, total] = offset.responseProperties;
    if (items === undefined || total === undefined) {
      throw new Error('offset_page has data and total');
    }
    return {
      ...offset,
      responseProperties: [
        { ...items, wireName: itemsName, path: [itemsName] },
        ...offsetFields.map(([purpose, wireName]) => ({
          ...total,
          wireName,
          path: [wireName],
          paginationPurpose: purpose,
        })),
      ],
    };
  }

  it.skipIf(!existsSync(pinnedOffsetPagination))(
    'gcore-python-a64efa11: writes an offset scheme with no total as GP does: the request offset plus the items, an empty page ending the list (GP pagination.py:435-454@a64efa11)',
    async () => {
      const written = await writeSchemeLines(toOffsetScheme('items', []));
      const pinned = readFileSync(pinnedOffsetPagination, 'utf8').split('\n');
      const start = written.findIndex((line) => line.startsWith('class SyncOffsetPage'));

      expect(written.slice(start + 1, start + 20)).toEqual(pinned.slice(435, 454));
    },
  );

  it.skipIf(!existsSync(pinnedPageNumberPagination))(
    'llama-parse-py-a1c45653: writes an offset scheme with a start field and a total as LP does (LP pagination.py:26-55@a1c45653)',
    async () => {
      const written = await writeSchemeLines(
        toOffsetScheme('jobs', [
          ['offset_total_count_field', 'total_count'],
          ['offset_count_start_field', 'offset'],
        ]),
      );
      const pinned = readFileSync(pinnedPageNumberPagination, 'utf8').split('\n');
      const start = written.findIndex((line) => line.startsWith('class SyncOffsetPage'));

      expect(written.slice(start + 1, start + 30)).toEqual(pinned.slice(26, 55));
    },
  );

  it('writes an offset scheme with a start field and no total to request the next offset until an empty page (composed, UNCONFIRMED)', async () => {
    const source = (
      await writeSchemeLines(toOffsetScheme('data', [['offset_count_start_field', 'offset']]))
    ).join('\n');

    expect(source).toContain(
      '        offset = self.offset\n        if offset is None:\n            return None  # type: ignore[unreachable]\n\n        length = len(self._get_page_items())\n        current_count = offset + length\n\n        return PageInfo(params={"offset": current_count})\n',
    );
    expect(source).toMatchSnapshot();
  });

  it.skipIf(!existsSync(pinnedOffsetPagination))(
    'gcore-python-a64efa11: writes a page whose response is the item array with GP build (GP pagination.py:383-406@a64efa11)',
    async () => {
      const numbered = toNumberedScheme('items', []);
      const wholeBody = {
        ...numbered,
        responseProperties: numbered.responseProperties.map((property) => ({
          ...property,
          isTopLevelArray: true,
        })),
      };
      const written = await writeSchemeLines(wholeBody);
      const pinned = readFileSync(pinnedOffsetPagination, 'utf8').split('\n');
      const start = written.findIndex((line) => line.startsWith('class SyncNumberedPage'));

      expect(written.slice(start + 1, start + 24)).toEqual(pinned.slice(383, 406));
      expect(written).toContain('_BaseModelT = TypeVar("_BaseModelT", bound=BaseModel)');
    },
  );

  it('writes header fields into build as TP does: a string as sent, an integer through maybe_coerce_integer (TP pagination.py:43-52@2ea32535)', async () => {
    const cursor = requireScheme(model, 'cursor_page');
    const [items, nextCursor] = cursor.responseProperties;
    const [, integerTotal] = requireScheme(model, 'offset_page').responseProperties;
    if (items === undefined || nextCursor === undefined || integerTotal === undefined) {
      throw new Error('cursor_page has data and next_cursor, offset_page an integer total');
    }
    const perPage = {
      ...nextCursor,
      wireName: 'per_page',
      path: ['per_page'],
      paginationPurpose: null,
      fromHeader: 'X-Per-Page',
      type: integerTotal.type,
    };
    const headerCursor = {
      ...cursor,
      responseProperties: [
        items,
        perPage,
        {
          ...nextCursor,
          wireName: 'after_cursor',
          path: ['after_cursor'],
          fromHeader: 'X-After-Cursor',
        },
      ],
    };
    const source = (await writeSchemeLines(headerCursor)).join('\n');

    expect(source).toContain(
      [
        '                **(cast(Mapping[str, Any], data) if is_mapping(data) else {"data": data}),',
        '                "per_page": maybe_coerce_integer(response.headers.get("X-Per-Page")),',
        '                "after_cursor": response.headers.get("X-After-Cursor"),',
      ].join('\n'),
    );
    expect(source).toContain('from ._utils import is_mapping, maybe_coerce_integer');
    expect(source).toMatchSnapshot();
  });
});
