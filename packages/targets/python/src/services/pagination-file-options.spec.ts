import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  type ISdkModel,
  ParameterLocation,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestTypesServices,
  formatPythonSource,
  withPythonPackage,
} from './python-fixture.spec-support.js';

const paginationFixtureDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/pagination/', import.meta.url),
);

/** TP `pagination.py` at `2ea32535` (modern-treasury-python), when the pinned source is cached. */
const pinnedModernTreasuryPagination = fileURLToPath(
  new URL(
    '../../../../../test/reference/.cache/modern-treasury-python-2ea32535-source/src/modern_treasury/pagination.py',
    import.meta.url,
  ),
);

/** LP `pagination.py` at `a1c45653` (llama-parse-py), when the pinned source is cached. */
const pinnedLlamaParsePagination = fileURLToPath(
  new URL(
    '../../../../../test/reference/.cache/llama-parse-py-a1c45653-source/src/llama_cloud/pagination.py',
    import.meta.url,
  ),
);

describe('PaginationFileService: continue_on_empty_items, description, max_per_page and body cursors (task 1388)', () => {
  const { paginationFileService } = createTestTypesServices();
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildFixtureModel(paginationFixtureDirectory, ['python']);
  });

  /** One scheme of the conformance `pagination` fixture, by its name. */
  function requireScheme(name: string): IPaginationSchemeModel {
    const scheme = model.paginationSchemes.find((candidate) => candidate.name === name);
    if (scheme === undefined) {
      throw new Error(`the fixture has no scheme ${name}`);
    }
    return scheme;
  }

  /** One response field of a fixture scheme, by its purpose. */
  function requireField(schemeName: string, purpose: string): IPaginationPropertyModel {
    const field = requireScheme(schemeName).responseProperties.find(
      (property) => property.paginationPurpose === purpose,
    );
    if (field === undefined) {
      throw new Error(`${schemeName} has no ${purpose} field`);
    }
    return field;
  }

  /** Writes one scheme, formatted, as lines. */
  async function writeSchemeLines(scheme: IPaginationSchemeModel): Promise<string[]> {
    const file = paginationFileService.buildPaginationFile(
      withPythonPackage({ ...model, paginationSchemes: [scheme] }, 'acme'),
    );
    return (file === null ? '' : await formatPythonSource(file)).split('\n');
  }

  /** The written lines from a class on, as many as the pin's slice holds. */
  function sliceFrom(written: readonly string[], classLine: string, length: number): string[] {
    const start = written.indexOf(classLine);
    return written.slice(start, start + length);
  }

  /** The fixture's `cursor_page` renamed, its cursor parameter and fields replaced. */
  function toCursorScheme(
    name: string,
    paramName: string,
    responseProperties: readonly IPaginationPropertyModel[],
  ): IPaginationSchemeModel {
    const cursor = requireScheme('cursor_page');
    const [param] = cursor.requestProperties;
    if (param === undefined) {
      throw new Error('cursor_page has a cursor parameter');
    }
    return {
      ...cursor,
      name,
      requestProperties: [{ ...param, wireName: paramName, path: [paramName] }],
      responseProperties,
    };
  }

  /** A response field of the fixture renamed, with its purpose and header. */
  function toField(
    source: IPaginationPropertyModel,
    wireName: string,
    paginationPurpose: string,
    fromHeader: string | null = null,
  ): IPaginationPropertyModel {
    return { ...source, wireName, path: [wireName], paginationPurpose, fromHeader };
  }

  it.skipIf(!existsSync(pinnedModernTreasuryPagination))(
    'modern-treasury-python-2ea32535: writes continue_on_empty_items as has_next_page from next_page_info, and a max_per_page response field as a plain field, as TP does (TP pagination.py:19-52@2ea32535)',
    async () => {
      const items = requireField('cursor_page', 'items');
      const page = {
        ...toCursorScheme('page', 'after_cursor', [
          toField(items, 'items', 'items'),
          toField(
            requireField('offset_page', 'offset_total_count_field'),
            'per_page',
            'max_per_page',
            'X-Per-Page',
          ),
          toField(
            requireField('cursor_page', 'next_cursor_field'),
            'after_cursor',
            'next_cursor_field',
            'X-After-Cursor',
          ),
        ]),
        continuesOnEmptyItems: true,
      };
      const written = await writeSchemeLines(page);
      const pinned = readFileSync(pinnedModernTreasuryPagination, 'utf8').split('\n').slice(18, 52);

      expect(sliceFrom(written, pinned[0] ?? '', 34)).toEqual(pinned);
    },
  );

  it.skipIf(!existsSync(pinnedLlamaParsePagination))(
    'llama-parse-py-a1c45653: writes a next cursor sent in the body as PageInfo(json=...), as LP does (LP pagination.py:302-319@a1c45653)',
    async () => {
      const post = {
        ...toCursorScheme('paginated_cursor_post', 'page_token', [
          toField(requireField('cursor_page', 'items'), 'items', 'items'),
          toField(
            requireField('cursor_page', 'next_cursor_field'),
            'next_page_token',
            'next_cursor_field',
          ),
        ]),
        paramLocation: ParameterLocation.body,
      };
      const written = await writeSchemeLines(post);
      const pinned = readFileSync(pinnedLlamaParsePagination, 'utf8').split('\n').slice(301, 319);

      expect(sliceFrom(written, pinned[0] ?? '', 18)).toEqual(pinned);
    },
  );

  it('writes a previous cursor sent in the body as PageInfo(json=...), read back from the JSON body (UNCONFIRMED, PG-4)', async () => {
    const next = requireField('cursor_page', 'next_cursor_field');
    const cursor = toCursorScheme('search_page', 'after', [
      requireField('cursor_page', 'items'),
      next,
      toField(next, 'previous_cursor', 'previous_cursor_field'),
    ]);
    const [after] = cursor.requestProperties;
    if (after === undefined) {
      throw new Error('the scheme has its next cursor parameter');
    }
    const twoWay = {
      ...cursor,
      paramLocation: ParameterLocation.body,
      requestProperties: [
        after,
        {
          ...after,
          wireName: 'before',
          path: ['before'],
          paginationPurpose: 'previous_cursor_param',
        },
      ],
    };
    const source = (await writeSchemeLines(twoWay)).join('\n');

    expect(source).toContain(
      [
        '        if is_mapping(self._options.json_data) and self._options.json_data.get("before"):',
        '            previous_cursor = self.previous_cursor',
        '            if not previous_cursor:',
        '                return None',
        '',
        '            return PageInfo(json={"before": previous_cursor})',
      ].join('\n'),
    );
    expect(source).toMatchSnapshot();
  });

  it('stops on a has_next_page field that is False before continuing past empty pages, as TypeScript does (UNCONFIRMED, ruling R39)', async () => {
    const continuing = { ...requireScheme('cursor_page'), continuesOnEmptyItems: true };

    expect((await writeSchemeLines(continuing)).join('\n')).toContain(
      [
        '    @override',
        '    def has_next_page(self) -> bool:',
        '        has_more = self.has_more',
        '        if has_more is False:',
        '            return False',
        '',
        '        return self.next_page_info() is not None',
      ].join('\n'),
    );
  });

  it('accepts a scheme description and writes nothing of it, as no pinned page class has a docstring (PG-5)', async () => {
    const described = { ...requireScheme('cursor_page'), description: 'Accounts.' };

    expect(await writeSchemeLines(described)).toEqual(
      await writeSchemeLines(requireScheme('cursor_page')),
    );
  });
});
