import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  type IPaginationSchemeModel,
  type ISdkModel,
  ParameterLocation,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';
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

/** SP `pagination.py` at `b51a3cc6` (spotted-py), when the pinned source is cached (`pnpm reference:fetch`). */
const pinnedCursorUrlPagination = fileURLToPath(
  new URL(
    '../../../../../test/reference/.cache/spotted-py-b51a3cc6-source/src/spotted/pagination.py',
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

/** The reason a build is refused with, or `null` when it is not refused. */
function findRefusalReason(build: () => unknown): string | null {
  try {
    build();
    return null;
  } catch (error) {
    return error instanceof UnwritableSdkModelException ? error.reason : null;
  }
}

describe('PaginationFileService', () => {
  const { paginationFileService } = createTestTypesServices();
  let model: ISdkModel;

  /** Builds `pagination.py` for a model holding only the named schemes, formatted as written. */
  async function writeSchemes(...names: string[]): Promise<string> {
    const file = paginationFileService.buildPaginationFile(
      withPythonPackage(
        {
          ...model,
          paginationSchemes: names.map((name) => requireScheme(model, name)),
        },
        'acme',
      ),
    );
    if (file === null) {
      throw new Error('no pagination file');
    }
    return formatPythonSource(file);
  }

  beforeAll(async () => {
    model = await buildFixtureModel(paginationFixtureDirectory, ['python']);
  });

  it('writes no file for an SDK with no scheme', () => {
    expect(
      paginationFileService.buildPaginationFile(
        withPythonPackage({ ...model, paginationSchemes: [] }, 'acme'),
      ),
    ).toBeNull();
  });

  it('writes a cursor scheme as the token page A shows: a sync and an async class named by the scheme', async () => {
    const source = await writeSchemes('cursor_page');

    expect(source).toContain('__all__ = ["SyncCursorPage", "AsyncCursorPage"]');
    expect(source).toContain(
      'class SyncCursorPage(BaseSyncPage[_T], BasePage[_T], Generic[_T]):\n    data: List[_T]\n    next_cursor: Optional[str] = None\n    has_more: Optional[bool] = None\n',
    );
    expect(source).toContain(
      'class AsyncCursorPage(BaseAsyncPage[_T], BasePage[_T], Generic[_T]):\n',
    );
    expect(source).toContain(
      '        next_cursor = self.next_cursor\n        if not next_cursor:\n            return None\n\n        return PageInfo(params={"after": next_cursor})\n',
    );
    expect(source).toContain(
      '        has_more = self.has_more\n        if has_more is not None and has_more is False:\n            return False\n\n        return super().has_next_page()\n',
    );
    expect(source).toMatchSnapshot();
  });

  it('writes a cursor_id scheme with a previous parameter as the id page L shows, backward from the first item', async () => {
    const source = await writeSchemes('cursor_id_page');

    expect(source).toContain('class CursorIDPageItem(Protocol):\n    id: Optional[str]\n');
    expect(source).toContain(
      '        is_forwards = not self._options.params.get("ending_before", False)\n',
    );
    expect(source).toContain('return PageInfo(params={"starting_after": item.id})');
    expect(source).toContain('return PageInfo(params={"ending_before": item.id})');
    expect(source).toContain('item = cast(Any, data[-1])');
    expect(source).toContain('item = cast(Any, data[0])');
    expect(source).toMatchSnapshot();
  });

  it('writes a cursor scheme sent in the body as a PageInfo with json', async () => {
    const source = await writeSchemes('search_page');

    expect(source).toContain('return PageInfo(json={"cursor": next_cursor})');
    expect(source).not.toContain('def has_next_page');
  });

  it('writes a fake_page scheme as a page with no next page, once its items are a field of the body', async () => {
    const single = requireScheme(model, 'single_page');
    const body = {
      ...single,
      responseProperties: single.responseProperties.map((property) => ({
        ...property,
        isTopLevelArray: false,
      })),
    };
    const file = paginationFileService.buildPaginationFile(
      withPythonPackage({ ...model, paginationSchemes: [body] }, 'acme'),
    );
    const source = file === null ? '' : await formatPythonSource(file);

    expect(source).toContain('def next_page_info(self) -> None:');
    expect(source).toContain('        return None\n');
    expect(source).not.toContain('PageInfo(');
  });

  it('writes the pairs of several schemes in config order, importing only what they use', async () => {
    const source = await writeSchemes('cursor_page', 'cursor_id_page');

    expect(source).toContain(
      '__all__ = ["SyncCursorPage", "AsyncCursorPage", "SyncCursorIDPage", "AsyncCursorIDPage"]',
    );
    expect(source.indexOf('class SyncCursorPage')).toBeLessThan(
      source.indexOf('class CursorIDPageItem'),
    );
    expect((await writeSchemes('search_page')).includes('cast')).toBe(false);
  });

  it('writes a page_number scheme with a current page field as the page H shows: fields in config order, the next page the current plus one up to the page count', async () => {
    const numbered = requireScheme(model, 'numbered_page');
    const [items, totalPages] = numbered.responseProperties;
    if (items === undefined || totalPages === undefined) {
      throw new Error('numbered_page has data and total_pages');
    }
    const withCurrentPage = {
      ...numbered,
      responseProperties: [
        {
          ...totalPages,
          wireName: 'page',
          path: ['page'],
          paginationPurpose: 'current_page_number_field',
        },
        items,
        totalPages,
      ],
    };
    const file = paginationFileService.buildPaginationFile(
      withPythonPackage({ ...model, paginationSchemes: [withCurrentPage] }, 'acme'),
    );
    const source = file === null ? '' : await formatPythonSource(file);

    expect(source).toContain(
      'class SyncNumberedPage(BaseSyncPage[_T], BasePage[_T], Generic[_T]):\n    page: Optional[int] = None\n    data: List[_T]\n    total_pages: Optional[int] = None\n',
    );
    expect(source).toContain(
      '    def next_page_info(self) -> Optional[PageInfo]:\n        current_page = self.page\n        if current_page is None:\n            current_page = 1\n\n        total_pages = self.total_pages\n        if total_pages is not None and current_page >= total_pages:\n            return None\n\n        return PageInfo(params={"page": current_page + 1})\n',
    );
    expect(source).not.toContain('def has_next_page');
    expect(source).toMatchSnapshot();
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

  it('writes the fixture page_number scheme, the request page with a total, as GP reads the page and LP stops (composed, UNCONFIRMED, PG-7)', async () => {
    const source = await writeSchemes('numbered_page');

    expect(source).toContain(
      [
        '        last_page = cast("int | None", self._options.params.get("page")) or 1',
        '',
        '        total_pages = self.total_pages',
        '        if total_pages is not None and last_page >= total_pages:',
        '            return None',
        '',
        '        return PageInfo(params={"page": last_page + 1})',
      ].join('\n'),
    );
    expect(source).toMatchSnapshot();
  });

  it.each([
    ['single_page', 'response field items is the whole body'],
    ['continuing_page', 'continue_on_empty_items, which no observed page overrides'],
  ])(
    'refuses %s with Unsupported/NotYetWritten, since no observed page covers it',
    (name, reason) => {
      const refused = (): unknown =>
        paginationFileService.buildPaginationFile(
          withPythonPackage({ ...model, paginationSchemes: [requireScheme(model, name)] }, 'acme'),
        );

      expect(findRefusalReason(refused)).toBe(reason);
    },
  );

  /**
   * The fixture's `link_page` with its next URL in the body, as SP declares its page: the URL field
   * `next` before the items `items`.
   *
   * @returns the scheme.
   */
  function toSpottedCursorUrlScheme(): IPaginationSchemeModel {
    const link = requireScheme(model, 'link_page');
    const [items, next] = link.responseProperties;
    if (items === undefined || next === undefined) {
      throw new Error('link_page has data and next');
    }
    return {
      ...link,
      name: 'cursor_url_page',
      responseProperties: [
        { ...next, fromHeader: null },
        { ...items, wireName: 'items', path: ['items'] },
      ],
    };
  }

  it('writes a cursor_url page that follows the next URL', async () => {
    const file = paginationFileService.buildPaginationFile(
      withPythonPackage({ ...model, paginationSchemes: [toSpottedCursorUrlScheme()] }, 'acme'),
    );
    const source = file === null ? '' : await formatPythonSource(file);

    expect(source).toContain('import httpx\n');
    expect(source).toContain(
      '        url = self.next\n        if url is None:\n            return None\n\n        return PageInfo(url=httpx.URL(url))\n',
    );
    expect(source).not.toContain('def build(');
    expect(source).toMatchSnapshot();
  });

  it.skipIf(!existsSync(pinnedCursorUrlPagination))(
    'spotted-py-b51a3cc6: writes a cursor_url page as SP does (SP pagination.py:15-52@b51a3cc6)',
    async () => {
      const file = paginationFileService.buildPaginationFile(
        withPythonPackage({ ...model, paginationSchemes: [toSpottedCursorUrlScheme()] }, 'acme'),
      );
      const written = (file === null ? '' : await formatPythonSource(file)).split('\n');
      const pinned = readFileSync(pinnedCursorUrlPagination, 'utf8').split('\n');
      const start = written.findIndex((line) => line.startsWith('class SyncCursorURLPage'));

      expect(written.slice(start, start + 38)).toEqual(pinned.slice(14, 52));
    },
  );

  it('writes a cursor_url page read from the Link header: its build sets the URL field from the rel="next" target (UNCONFIRMED, PG-1)', async () => {
    const source = await writeSchemes('link_page');

    expect(source).toContain('_BaseModelT = TypeVar("_BaseModelT", bound=BaseModel)\n');
    expect(source).toContain('    next: Optional[str] = None\n');
    expect(source).toContain(
      [
        '    @classmethod',
        '    def build(cls: Type[_BaseModelT], *, response: Response, data: object) -> _BaseModelT:  # noqa: ARG003',
        '        return cls.construct(',
        '            None,',
        '            **{',
        '                **(cast(Mapping[str, Any], data) if is_mapping(data) else {"data": data}),',
        '                "next": response.links.get("next", {}).get("url"),',
        '            },',
        '        )',
      ].join('\n'),
    );
    expect(source).toMatchSnapshot();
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

  it('writes the fixture offset scheme, whose total may be missing, to stop only at a present total (F13), an empty page ending the list through has_next_page', async () => {
    const source = await writeSchemes('offset_page');

    expect(source).toContain(
      'class SyncOffsetPage(BaseSyncPage[_T], BasePage[_T], Generic[_T]):\n    data: List[_T]\n    total: Optional[int] = None\n',
    );
    expect(source).toContain(
      [
        '        offset = self._options.params.get("offset") or 0',
        '        if not isinstance(offset, int):',
        `            raise ValueError(f'Expected "offset" param to be an integer but got {offset}')`,
        '',
        '        length = len(self._get_page_items())',
        '        current_count = offset + length',
        '',
        '        total = self.total',
        '',
        '        if total is not None and current_count >= total:',
        '            return None',
        '',
        '        return PageInfo(params={"offset": current_count})',
      ].join('\n'),
    );
    expect(source).toMatchSnapshot();
  });

  it.each([
    ['offset_page', 'an offset sent in the body'],
    ['numbered_page', 'a page number read from the request and sent in the body'],
  ])(
    'refuses %s sent in the body, whose offset or page no observed page reads there',
    (name, reason) => {
      const inBody = {
        ...requireScheme(model, name),
        paramLocation: ParameterLocation.body,
      };
      const refused = (): unknown =>
        paginationFileService.buildPaginationFile(
          withPythonPackage({ ...model, paginationSchemes: [inBody] }, 'acme'),
        );

      expect(findRefusalReason(refused)).toBe(reason);
    },
  );

  it('refuses an offset scheme without its total count field, which the GP page stops at', () => {
    const offset = requireScheme(model, 'offset_page');
    const withoutTotal = {
      ...offset,
      responseProperties: offset.responseProperties.filter(
        ({ paginationPurpose }) => paginationPurpose !== 'offset_total_count_field',
      ),
    };
    const refused = (): unknown =>
      paginationFileService.buildPaginationFile(
        withPythonPackage({ ...model, paginationSchemes: [withoutTotal] }, 'acme'),
      );

    expect(findRefusalReason(refused)).toBe(
      'a cursor without its offset_count_param or offset_total_count_field',
    );
  });

  it('anthropic-sdk-python-0.90.0: writes a request field of no purpose, such as limit, into no page, as A does (parity round 1, M7; A pagination.py:13-47@40155da)', async () => {
    const cursorPage = requireScheme(model, 'cursor_page');
    const [nextParam] = cursorPage.requestProperties;
    if (nextParam === undefined) {
      throw new Error('cursor_page has a request field');
    }
    const limit = { ...nextParam, name: 'limit', wireName: 'limit', paginationPurpose: null };
    const withLimit = {
      ...cursorPage,
      requestProperties: [limit, ...cursorPage.requestProperties],
    };
    const source = await formatPythonSource(
      paginationFileService.buildPaginationFile(
        withPythonPackage({ ...model, paginationSchemes: [withLimit] }, 'acme'),
      ) ?? { path: '', content: '' },
    );

    expect(source).toBe(await writeSchemes('cursor_page'));
  });

  it('refuses a description, which no observed page carries', () => {
    const described = { ...requireScheme(model, 'cursor_page'), description: 'Accounts.' };

    expect(() =>
      paginationFileService.buildPaginationFile(
        withPythonPackage({ ...model, paginationSchemes: [described] }, 'acme'),
      ),
    ).toThrow(UnwritableSdkModelException);
  });
});
