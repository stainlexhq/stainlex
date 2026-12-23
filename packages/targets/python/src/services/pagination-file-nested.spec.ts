import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IPaginationSchemeModel, ISdkModel } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestTypesServices,
  formatPythonSource,
  withPythonPackage,
} from './python-fixture.spec-support.js';

/** The `pagination-nested` conformance fixture, whose spec the schemes below are declared beside. */
const nestedFixtureDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/pagination-nested/', import.meta.url),
);

/** CP `pagination.py` at `528eb8e8` (cloudflare-python), when the pinned source is cached. */
const pinnedCloudflarePagination = fileURLToPath(
  new URL(
    '../../../../../test/reference/.cache/cloudflare-python-528eb8e8-source/src/cloudflare/pagination.py',
    import.meta.url,
  ),
);

/** GP `pagination.py` at `a64efa11` (gcore-python), when the pinned source is cached. */
const pinnedGcorePagination = fileURLToPath(
  new URL(
    '../../../../../test/reference/.cache/gcore-python-a64efa11-source/src/gcore/pagination.py',
    import.meta.url,
  ),
);

/** The CP and GP schemes whose fields sit in holders, declared as their pages read them. */
const nestedSchemesConfig = [
  'organization: { name: acme }',
  'environments: { production: https://production.conformance.invalid }',
  'pagination:',
  '  - name: v4_page_pagination',
  '    type: page_number',
  '    request:',
  '      page: { type: integer, x-stainless-pagination-property: { purpose: page_number_param } }',
  '    response:',
  '      result:',
  '        type: object',
  '        properties:',
  '          items: { type: array, x-stainless-pagination-property: { purpose: items } }',
  '      result_info:',
  '        type: object',
  '        properties: { page: { type: integer }, per_page: { type: integer } }',
  '  - name: cursor_pagination',
  '    type: cursor',
  '    request:',
  '      cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }',
  '    response:',
  '      result: { type: array, x-stainless-pagination-property: { purpose: items } }',
  '      result_info:',
  '        type: object',
  '        properties:',
  '          count: { type: integer }',
  '          cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }',
  '          per_page: { type: integer }',
  '  - name: cursor_pagination_after',
  '    type: cursor',
  '    request:',
  '      cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }',
  '    response:',
  '      result: { type: array, x-stainless-pagination-property: { purpose: items } }',
  '      result_info:',
  '        type: object',
  '        properties:',
  '          cursors:',
  '            type: object',
  '            properties:',
  '              after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }',
  '  - name: offset_page_cdn_logs',
  '    type: offset',
  '    request:',
  '      offset: { type: integer, x-stainless-pagination-property: { purpose: offset_count_param } }',
  '    response:',
  '      data: { type: array, x-stainless-pagination-property: { purpose: items } }',
  '      meta:',
  '        type: object',
  '        properties:',
  '          count: { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }',
  'resources:',
  '  zones:',
  '    models: { zone: Zone }',
  '    methods:',
  '      list: { endpoint: get /zones, paginated: cursor_pagination }',
  '',
].join('\n');

describe('PaginationFileService: fields nested in a holder, against CP and GP (task 1387)', () => {
  const { paginationFileService, paginationSchemeService } = createTestTypesServices();
  let directory: string;
  let model: ISdkModel;

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'stainlex-nested-pages-'));
    copyFileSync(join(nestedFixtureDirectory, 'openapi.yml'), join(directory, 'openapi.yml'));
    writeFileSync(join(directory, 'stainless.yml'), nestedSchemesConfig, 'utf8');
    const built = await buildFixtureModel(directory, ['python']);
    model = {
      ...built,
      casing: { ...built.casing, initialisms: [...built.casing.initialisms, 'cdn'] },
    };
  });

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  /** One scheme of the config above, by its name. */
  function requireScheme(name: string): IPaginationSchemeModel {
    const scheme = model.paginationSchemes.find((candidate) => candidate.name === name);
    if (scheme === undefined) {
      throw new Error(`the config has no scheme ${name}`);
    }
    return scheme;
  }

  /** Writes the named schemes, formatted, as lines. */
  async function writeSchemeLines(...names: string[]): Promise<string[]> {
    const file = paginationFileService.buildPaginationFile(
      withPythonPackage({ ...model, paginationSchemes: names.map(requireScheme) }, 'acme'),
    );
    return (file === null ? '' : await formatPythonSource(file)).split('\n');
  }

  /** The written lines from a class on, as many as the pin's slice holds. */
  function sliceFrom(written: readonly string[], classLine: string, length: number): string[] {
    const start = written.indexOf(classLine);
    return written.slice(start, start + length);
  }

  it.skipIf(!existsSync(pinnedCloudflarePagination))(
    'cloudflare-python-528eb8e8: writes items nested in a generic holder beside a plain holder as CP does (CP pagination.py:41-69@528eb8e8)',
    async () => {
      const written = await writeSchemeLines('v4_page_pagination');
      const pinned = readFileSync(pinnedCloudflarePagination, 'utf8').split('\n').slice(40, 69);

      expect(
        sliceFrom(written, 'class V4PagePaginationResult(GenericModel, Generic[_T]):', 29),
      ).toEqual(pinned);
      expect(written).toContain('from ._models import BaseModel, GenericModel');
    },
  );

  it.skipIf(!existsSync(pinnedCloudflarePagination))(
    'cloudflare-python-528eb8e8: writes a cursor nested in a holder as CP does (CP pagination.py:135-163@528eb8e8)',
    async () => {
      const written = await writeSchemeLines('cursor_pagination');
      const pinned = readFileSync(pinnedCloudflarePagination, 'utf8').split('\n').slice(134, 163);

      expect(sliceFrom(written, 'class CursorPaginationResultInfo(BaseModel):', 29)).toEqual(
        pinned,
      );
    },
  );

  it.skipIf(!existsSync(pinnedCloudflarePagination))(
    'cloudflare-python-528eb8e8: writes a cursor two holders deep, the inner holder first, as CP does (CP pagination.py:189-218@528eb8e8)',
    async () => {
      const written = await writeSchemeLines('cursor_pagination_after');
      const pinned = readFileSync(pinnedCloudflarePagination, 'utf8').split('\n').slice(188, 218);

      expect(sliceFrom(written, 'class CursorPaginationAfterCursors(BaseModel):', 30)).toEqual(
        pinned,
      );
    },
  );

  it.skipIf(!existsSync(pinnedGcorePagination))(
    'gcore-python-a64efa11: writes an offset total nested in a holder as GP does (GP pagination.py:497-531@a64efa11)',
    async () => {
      const written = await writeSchemeLines('offset_page_cdn_logs');
      const pinned = readFileSync(pinnedGcorePagination, 'utf8').split('\n').slice(496, 531);

      expect(sliceFrom(written, 'class OffsetPageCDNLogsMeta(BaseModel):', 35)).toEqual(pinned);
    },
  );

  it('exports each holder before its pages, outer holders first, as CP does (CP pagination.py:9-36@528eb8e8)', async () => {
    const source = (await writeSchemeLines('cursor_pagination_after', 'offset_page_cdn_logs')).join(
      '\n',
    );

    expect(source).toContain(
      [
        '__all__ = [',
        '    "CursorPaginationAfterResultInfo",',
        '    "CursorPaginationAfterCursors",',
        '    "SyncCursorPaginationAfter",',
        '    "AsyncCursorPaginationAfter",',
        '    "OffsetPageCDNLogsMeta",',
        '    "SyncOffsetPageCDNLogs",',
        '    "AsyncOffsetPageCDNLogs",',
        ']',
      ].join('\n'),
    );
  });

  it('refuses a holder model named like a declared model, beside a Model/GeneratedNameClash Error', () => {
    const [zone] = model.models;
    if (zone === undefined) {
      throw new Error('the fixture declares Zone');
    }
    const clashing = {
      ...withPythonPackage(model, 'acme'),
      models: [...model.models, { ...zone, name: 'CursorPaginationResultInfo' }],
      paginationSchemes: [requireScheme('cursor_pagination')],
    };
    const reason = 'the holder model CursorPaginationResultInfo has the name of a declared model';

    expect(
      paginationSchemeService.findSchemeShapes(clashing).map((shape) => shape.description),
    ).toEqual([`pagination scheme cursor_pagination: ${reason}`]);
    expect(paginationSchemeService.listHolderNameClashErrors(clashing)).toEqual([
      {
        code: 'Model/GeneratedNameClash',
        severity: 'error',
        specPointer: null,
        configKeyPath: 'pagination[0]',
        description: `pagination scheme cursor_pagination: ${reason}, so the scheme is not written`,
      },
    ]);
  });

  it('refuses a nested request field and a header field read into a holder, which no page has', () => {
    const cursor = requireScheme('cursor_pagination');
    const [param] = cursor.requestProperties;
    const nestedCursor = cursor.responseProperties.find(({ path }) => path.length > 1);
    if (param === undefined || nestedCursor === undefined) {
      throw new Error('cursor_pagination has a cursor param and a nested field');
    }
    const nestedParam = { ...cursor, requestProperties: [{ ...param, path: ['page', 'cursor'] }] };
    const headerInHolder = {
      ...cursor,
      responseProperties: cursor.responseProperties.map((property) =>
        property === nestedCursor ? { ...property, fromHeader: 'X-Cursor' } : property,
      ),
    };
    const reasons = paginationSchemeService
      .findSchemeShapes({ ...model, paginationSchemes: [nestedParam, headerInHolder] })
      .map((shape) => shape.description);

    expect(reasons).toEqual([
      'pagination scheme cursor_pagination: request field cursor is nested in another field',
      'pagination scheme cursor_pagination: response field count is read from a header into another field',
    ]);
  });
});
