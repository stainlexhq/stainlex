import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IPaginationSchemeModel, ISdkModel } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule, withPythonPackage } from './python-fixture.spec-support.js';
import {
  installPython,
  installTimeoutMs,
  repositoryRoot,
  runPytest,
  writeFiles,
} from '../../test/python-process.js';
import type { ISdkVariant } from '../interfaces/i-sdk-variant.js';

const testsDirectory = fileURLToPath(new URL('../../test/pytest/', import.meta.url));

/** The tests' stand-in for the package name. */
const packageNamePlaceholder = /_stainlex_pkg/g;

/** The package name both SDKs are written under. */
const packageName = 'acme';

/** The `pagination` fixture's schemes the writer writes as they are. */
const writtenSchemeNames: readonly string[] = ['cursor_id_page', 'cursor_page', 'search_page'];

/** The `pagination` fixture's resources whose schemes are written, with `invoices` once its scheme is. */
const writtenResourceNames: readonly string[] = ['cards', 'accounts', 'charges', 'invoices'];

/**
 * The fixture's `numbered_page` with a current page field, `page`, before its items: the form H shows
 * (`H pagination.py:13-37@9be4f05`). The fixture's own scheme has none, so the writer refuses it.
 *
 * @param scheme - the fixture's `numbered_page`.
 * @returns the scheme with its current page field.
 */
function withCurrentPageField(scheme: IPaginationSchemeModel): IPaginationSchemeModel {
  const totalPages = scheme.responseProperties.find(
    ({ paginationPurpose }) => paginationPurpose === 'total_page_count_field',
  );
  if (totalPages === undefined) {
    throw new Error('numbered_page has a total page count field');
  }
  const currentPage = {
    ...totalPages,
    wireName: 'page',
    path: ['page'],
    paginationPurpose: 'current_page_number_field',
  };
  return { ...scheme, responseProperties: [currentPage, ...scheme.responseProperties] };
}

/**
 * The `pagination` fixture with only the schemes the writer writes, `numbered_page` given its current
 * page field, and the resources that page by them.
 *
 * @param fixture - the fixture's model.
 * @returns the model to write.
 */
function selectWrittenPages(fixture: ISdkModel): ISdkModel {
  return {
    ...fixture,
    paginationSchemes: fixture.paginationSchemes.flatMap((scheme) => {
      if (scheme.name === 'numbered_page') {
        return [withCurrentPageField(scheme)];
      }
      return writtenSchemeNames.includes(scheme.name) ? [scheme] : [];
    }),
    resources: fixture.resources.filter(({ name }) => writtenResourceNames.includes(name)),
  };
}

/** The camelCase wire names the `pagination-nested` scheme's items and holder are given. */
const camelCaseWireNames: ReadonlyMap<string, string> = new Map([
  ['result', 'pageItems'],
  ['result_info', 'resultInfo'],
]);

/**
 * The `pagination-nested` fixture with its items `pageItems` and its holder `resultInfo`, wire names
 * Python casing changes, so the page reads both through an alias (task 1387, review I1).
 *
 * @param fixture - the fixture's model.
 * @returns the model to write.
 */
function withCamelCaseFields(fixture: ISdkModel): ISdkModel {
  return {
    ...fixture,
    paginationSchemes: fixture.paginationSchemes.map((scheme) => ({
      ...scheme,
      responseProperties: scheme.responseProperties.map((property) => {
        const path = property.isItemField
          ? property.path
          : property.path.map((wireName) => camelCaseWireNames.get(wireName) ?? wireName);
        return { ...property, path, wireName: path.at(-1) ?? property.wireName };
      }),
    })),
  };
}

/**
 * The model each SDK is written from.
 *
 * @param fixtureName - the fixture.
 * @param fixture - its model.
 * @returns the model to write.
 */
function selectVariantModel(fixtureName: string, fixture: ISdkModel): ISdkModel {
  if (fixtureName === 'pagination') {
    return selectWrittenPages(fixture);
  }
  if (fixtureName === 'pagination-nested') {
    return withCamelCaseFields(fixture);
  }
  return fixture;
}

/** The SDKs written, each with the pytest file that runs against it. */
const sdkVariants: readonly ISdkVariant[] = [
  { variantName: 'pagination', testFileName: 'test_paginated_methods.py' },
  { variantName: 'pagination-single', testFileName: 'test_paginated_single.py' },
  { variantName: 'pagination-nested', testFileName: 'test_paginated_aliased.py' },
];

describe('the generated paginated methods, tested offline with pytest (M5 task 434)', () => {
  let root: string;
  let pythons: Map<1 | 2, string>;
  const sdkDirectories = new Map<string, string>();

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-paginated-'));
    for (const { variantName: fixtureName, testFileName: testFile } of sdkVariants) {
      const fixture = await buildConformanceFixtureModel(fixtureName);
      const model = selectVariantModel(fixtureName, fixture);
      const files = await createTestPythonModule().pythonWriter.write(
        withPythonPackage(model, packageName),
        { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() },
      );
      const sdkDirectory = join(root, fixtureName);
      writeFiles(sdkDirectory, files);
      writeFiles(sdkDirectory, [
        {
          path: `tests/${testFile}`,
          content: readFileSync(join(testsDirectory, testFile), 'utf8').replace(
            packageNamePlaceholder,
            packageName,
          ),
        },
      ]);
      sdkDirectories.set(fixtureName, sdkDirectory);
    }
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([2, 1] as const)(
    'walks every written scheme through its list method, sync and async, under Pydantic v%i',
    async (pydanticMajor) => {
      const report = await runPytest(
        pythons.get(pydanticMajor) ?? '',
        sdkDirectories.get('pagination') ?? '',
      );

      for (const name of [
        'test_a_cursor_list_walks_every_page_and_sends_the_cursor',
        'test_a_cursor_id_list_walks_backwards_when_called_with_the_previous_parameter',
        'test_a_paginated_post_sends_its_arguments_and_the_next_cursor_in_the_body',
        'test_a_page_number_list_stops_at_the_page_count',
        'test_the_first_page_is_fetched_by_the_call_and_iterated_by_hand',
        'test_the_async_list_is_iterated_with_async_for',
        'test_the_async_list_awaited_is_the_first_page',
      ]) {
        expect(report).toContain(`test_paginated_methods.py::${name} PASSED`);
      }
    },
  );

  it.each([2, 1] as const)(
    'pages list_cards, which names no scheme, by the only one (F13 acceptance 5 and 1) under Pydantic v%i',
    async (pydanticMajor) => {
      const report = await runPytest(
        pythons.get(pydanticMajor) ?? '',
        sdkDirectories.get('pagination-single') ?? '',
      );

      for (const name of [
        'test_list_cards_yields_25_items_in_3_requests_after_items_10_and_20',
        'test_list_cards_async_yields_the_same_items',
      ]) {
        expect(report).toContain(`test_paginated_single.py::${name} PASSED`);
      }
    },
  );

  it.each([2, 1] as const)(
    'fills camelCase items and holder fields through their aliases and pages on, under Pydantic v%i',
    async (pydanticMajor) => {
      const report = await runPytest(
        pythons.get(pydanticMajor) ?? '',
        sdkDirectories.get('pagination-nested') ?? '',
      );

      for (const name of [
        'test_camel_case_items_and_holder_fill_the_page_and_page_on',
        'test_camel_case_items_and_holder_page_on_async',
      ]) {
        expect(report).toContain(`test_paginated_aliased.py::${name} PASSED`);
      }
    },
  );
});
