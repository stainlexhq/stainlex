import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IPaginationSchemeModel } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule, skeletonFixtureDirectory } from './python-fixture.spec-support.js';
import {
  installPython,
  installTimeoutMs,
  repositoryRoot,
  runPytest,
  writeFiles,
} from '../../test/python-process.js';

const paginationTestsDirectory = fileURLToPath(new URL('../../test/pytest/', import.meta.url));
const paginationFixtureDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/pagination/', import.meta.url),
);

/**
 * The four schemes the fixture lacks, built from its own: a `cursor` scheme with a previous pair
 * (`token_page`: `before` and `first` beside `after` and `next_cursor`), a `fake_page` whose items
 * are a field of the body (`single_page`, which the fixture makes the whole body) and a `cursor_url`
 * scheme whose next URL is a body field (`url_page`, from `link_page`'s `Link` header field), and an
 * `offset` scheme with no total (`open_offset_page`, from `offset_page`).
 *
 * @param schemes - the fixture's schemes.
 * @returns `token_page`, `single_page`, `url_page` and `open_offset_page`.
 */
function buildVariantSchemes(schemes: readonly IPaginationSchemeModel[]): IPaginationSchemeModel[] {
  const cursor = requireScheme(schemes, 'cursor_page');
  const single = requireScheme(schemes, 'single_page');
  const link = requireScheme(schemes, 'link_page');
  const offset = requireScheme(schemes, 'offset_page');
  const [nextParam] = cursor.requestProperties;
  const nextField = cursor.responseProperties.find(
    ({ paginationPurpose }) => paginationPurpose === 'next_cursor_field',
  );
  if (nextParam === undefined || nextField === undefined) {
    throw new Error('the cursor scheme has its cursor param and field');
  }
  return [
    {
      ...cursor,
      name: 'token_page',
      requestProperties: [
        ...cursor.requestProperties,
        {
          ...nextParam,
          wireName: 'before',
          path: ['before'],
          paginationPurpose: 'previous_cursor_param',
        },
      ],
      responseProperties: [
        ...cursor.responseProperties,
        {
          ...nextField,
          wireName: 'first',
          path: ['first'],
          paginationPurpose: 'previous_cursor_field',
        },
      ],
    },
    {
      ...single,
      responseProperties: single.responseProperties.map((property) => ({
        ...property,
        isTopLevelArray: false,
      })),
    },
    {
      ...link,
      name: 'url_page',
      responseProperties: link.responseProperties.map((property) => ({
        ...property,
        fromHeader: null,
      })),
    },
    {
      ...offset,
      name: 'open_offset_page',
      responseProperties: offset.responseProperties.filter(
        ({ paginationPurpose }) => paginationPurpose !== 'offset_total_count_field',
      ),
    },
  ];
}

/** Finds one scheme by its configured name. */
function requireScheme(
  schemes: readonly IPaginationSchemeModel[],
  name: string,
): IPaginationSchemeModel {
  const scheme = schemes.find((candidate) => candidate.name === name);
  if (scheme === undefined) {
    throw new Error(`the fixture has no scheme ${name}`);
  }
  return scheme;
}

/** The tests' stand-in for the package name. */
const packageNamePlaceholder = /_stainlex_pkg/g;

/** The skeleton fixture's `targets.python.package_name`. */
const skeletonPackageName = 'acme';

describe('the generated pagination.py, tested offline with pytest (M5 task 412)', () => {
  let root: string;
  let sdkDirectory: string;
  let pythons: Map<1 | 2, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const skeleton = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    const schemes = await buildFixtureModel(paginationFixtureDirectory, ['python']);
    const model = {
      ...skeleton,
      paginationSchemes: [
        ...schemes.paginationSchemes.filter(({ name }) =>
          ['cursor_page', 'cursor_id_page', 'search_page', 'offset_page', 'link_page'].includes(
            name,
          ),
        ),
        ...buildVariantSchemes(schemes.paginationSchemes),
      ],
    };
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-pagination-'));
    sdkDirectory = join(root, 'sdk');
    writeFiles(sdkDirectory, files);
    writeFiles(
      sdkDirectory,
      readdirSync(paginationTestsDirectory)
        .filter((name) => name === 'test_pagination.py')
        .map((name) => ({
          path: `tests/${name}`,
          content: readFileSync(join(paginationTestsDirectory, name), 'utf8').replace(
            packageNamePlaceholder,
            skeletonPackageName,
          ),
        })),
    );
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([2, 1] as const)(
    'imports and walks two pages of a cursor and a cursor_id list, an offset list to its total or an empty page (task 1326), a cursor_url list to its last URL, from the body or the Link header (task 1383), and an offset list with no total to an empty page (task 1385), under Pydantic v%i, through _get_api_list, with the items built as the model',
    async (pydanticMajor) => {
      const report = await runPytest(pythons.get(pydanticMajor) ?? '', sdkDirectory);

      for (const name of [
        'test_a_cursor_list_walks_two_pages_through_get_api_list',
        'test_has_more_false_stops_a_page_that_still_names_a_cursor',
        'test_a_cursor_id_list_pages_on_the_last_items_id',
        'test_a_cursor_id_list_that_sent_the_previous_parameter_pages_backwards_from_the_first_item',
        'test_the_async_pages_walk_the_same_way',
        'test_a_cursor_with_a_previous_pair_pages_backwards_when_the_request_sent_the_previous_parameter',
        'test_a_fake_page_has_its_items_and_never_a_next_page',
        'test_a_cursor_sent_in_the_body_is_merged_into_the_next_posts_json',
        'test_an_offset_list_walks_three_pages_and_stops_at_the_total',
        'test_an_offset_list_stops_on_an_empty_page_before_its_total',
        'test_a_cursor_url_list_walks_three_pages_and_stops_on_a_missing_url',
        'test_a_cursor_url_list_read_from_the_link_header_follows_rel_next',
        'test_an_offset_list_with_no_total_walks_until_an_empty_page',
      ]) {
        expect(report).toContain(`test_pagination.py::${name} PASSED`);
      }
    },
  );
});
