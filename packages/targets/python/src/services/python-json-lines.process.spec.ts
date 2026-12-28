import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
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

const testsDirectory = fileURLToPath(new URL('../../test/pytest/', import.meta.url));

/** The tests' stand-in for the package name. */
const packageNamePlaceholder = /_stainlex_pkg/g;

/** The package name both SDKs are written under. */
const packageName = 'conformance';

/**
 * The `streaming-default` fixture with only its `batches` resource: its `events.tail`, a stream no
 * param switches on, stays refused (task 437).
 *
 * @param fixture - the fixture's model.
 * @returns the model to write.
 */
function selectJsonLinesResources(fixture: ISdkModel): ISdkModel {
  return { ...fixture, resources: fixture.resources.filter(({ name }) => name === 'batches') };
}

/** The SDKs written, each with the pytest file that runs against it and its expected tests. */
const sdkVariants: ReadonlyArray<readonly [string, string, readonly string[]]> = [
  [
    'streaming',
    'test_json_lines.py',
    [
      'test_results_returns_the_decoder_and_yields_each_line_until_done',
      'test_results_refuses_an_empty_batch_id_before_any_request',
      'test_async_results_returns_the_async_decoder_read_with_async_for',
      'test_results_with_raw_response_parses_to_the_decoder',
    ],
  ],
  [
    'streaming-default',
    'test_json_lines_unconfigured.py',
    [
      'test_export_yields_every_line_and_reads_the_unterminated_last_one',
      'test_async_export_yields_the_same_records',
    ],
  ],
];

describe('the generated JSON Lines methods, tested offline with pytest (M5 task 437)', () => {
  let root: string;
  let pythons: Map<1 | 2, string>;
  const sdkDirectories = new Map<string, string>();

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-json-lines-'));
    for (const [fixtureName, testFile] of sdkVariants) {
      const fixture = await buildConformanceFixtureModel(fixtureName);
      const model = fixtureName === 'streaming' ? fixture : selectJsonLinesResources(fixture);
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

  it.each(
    sdkVariants.flatMap(([fixtureName, testFile, testNames]) =>
      ([2, 1] as const).map((pydanticMajor) => ({
        fixtureName,
        testFile,
        testNames,
        pydanticMajor,
      })),
    ),
  )(
    'reads $fixtureName JSON Lines methods, sync and async, under Pydantic v$pydanticMajor',
    async ({ fixtureName, testFile, testNames, pydanticMajor }) => {
      const report = await runPytest(
        pythons.get(pydanticMajor) ?? '',
        sdkDirectories.get(fixtureName) ?? '',
      );

      for (const name of testNames) {
        expect(report).toContain(`${testFile}::${name} PASSED`);
      }
    },
  );
});
