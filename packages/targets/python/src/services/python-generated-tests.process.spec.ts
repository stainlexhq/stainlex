import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { type IMockServerHandle, startPrism } from '../../test/prism-mock.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';
import {
  installPython,
  installTimeoutMs,
  repositoryRoot,
  runGeneratedPytest,
  writeFiles,
} from '../../test/python-process.js';

/**
 * The generated-test fixture: two path params, a bounded query with an enum, a JSON body with an
 * object, a union, a list with `minItems` and a bounded string, and the `rules` resource (task 474). Prism validates every request
 * against it and answers a refused one with 422, so a passing suite proves the derived values.
 */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/generated-tests/', import.meta.url),
);

/**
 * One test per rule the writer-kit deriver lifted from 421's fail-safe (task 474), each named so a
 * method left untested cannot pass unseen: a pattern, the byte format, an exclusive oneOf, an object
 * example, a date-time example of the wrong shape, an optional field with no valid value left out (D4), a
 * body's and an object's minProperties and maxProperties, a forbidden property set, required
 * alternatives, a query list of objects left out of the optional call (T15), a byte example Prism
 * refuses (derived instead) and a model whose required `id` is `readOnly` (left out; fix round 1). The T16 (`fail`) and T17 (`public`) methods, and `hidden`, whose body requires a name no
 * property declares, must have no test at all.
 */
const liftedRuleTests: readonly string[] = [
  'test_method_patterned',
  'test_method_encoded',
  'test_method_exclusive',
  'test_method_contact',
  'test_method_schedule',
  'test_method_weigh_with_all_params',
  'test_method_tune',
  'test_method_tune_with_all_params',
  'test_method_prefer',
  'test_method_filter',
  'test_method_cap_with_all_params',
  'test_method_trim',
  'test_method_trim_with_all_params',
  'test_method_exclude_with_all_params',
  'test_method_pick',
  'test_method_pick_with_all_params',
  'test_method_adopt',
];

describe('the generated Python tests, run offline with pytest against Prism (M5a task 421)', () => {
  let root: string;
  let sdkDirectory: string;
  let prism: IMockServerHandle;
  let pythons: Map<1 | 2, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-generated-tests-'));
    sdkDirectory = join(root, 'sdk');
    const model = await buildFixtureModel(fixtureDirectory, ['python']);
    writeFiles(
      sdkDirectory,
      await createTestPythonModule().pythonWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    );
    prism = await startPrism(join(fixtureDirectory, 'openapi.yml'));
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(async () => {
    await prism.stop();
    rmSync(root, { recursive: true, force: true });
  });

  it.each([2, 1] as const)(
    'passes the resource tests, every value accepted by Prism, and test_client.py under Pydantic v%i',
    async (pydanticMajor) => {
      const { code, report } = await runGeneratedPytest(
        pythons.get(pydanticMajor) ?? '',
        sdkDirectory,
        prism.baseUrl,
      );

      expect(report).not.toMatch(/ FAILED| ERROR/);
      expect(code).toBe(0);
      for (const name of [
        'test_cards.py::TestCards::test_method_create_with_all_params[strict] PASSED',
        'test_cards.py::TestCards::test_method_search_with_all_params[strict] PASSED',
        'test_cards.py::TestAsyncCards::test_streaming_response_remove[loose] PASSED',
        'test_accounts.py::TestAccounts::test_path_params_retrieve_card[strict] PASSED',
        'test_client.py::TestAcme::test_multipart_repeating_array PASSED',
        'test_client.py::TestAcme::test_binary_content_upload PASSED',
        ...liftedRuleTests.map((test) => `test_rules.py::TestRules::${test}[strict] PASSED`),
      ]) {
        expect(report).toContain(name);
      }
      expect(report).not.toMatch(/test_rules\.py::TestRules::test_\w+_(fail|public|hidden)\[/);
    },
    installTimeoutMs,
  );
});
