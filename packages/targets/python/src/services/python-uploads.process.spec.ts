import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestPythonModule,
  graftUploads,
  skeletonFixtureDirectory,
} from './python-fixture.spec-support.js';
import {
  installPython,
  installTimeoutMs,
  repositoryRoot,
  runPytest,
  writeFiles,
} from '../../test/python-process.js';
import type { ISdkVariant } from '../interfaces/i-sdk-variant.js';

const testsDirectory = fileURLToPath(new URL('../../test/pytest/', import.meta.url));
const conformanceFixtures = fileURLToPath(
  new URL('../../../../conformance/fixtures/', import.meta.url),
);

/** The tests' stand-in for the package name. */
const packageNamePlaceholder = /_stainlex_pkg/g;

/** The skeleton fixture's `targets.python.package_name`. */
const skeletonPackageName = 'acme';

/** The conformance fixtures written, each with the pytest file that runs against its SDK. */
const uploadVariants: readonly ISdkVariant[] = [
  { variantName: 'uploads', testFileName: 'test_uploads.py' },
  { variantName: 'uploads-repeat', testFileName: 'test_uploads_repeat.py' },
];

describe('the generated uploads and request bodies, tested offline with pytest (M5 task 413)', () => {
  let root: string;
  let pythons: Map<1 | 2, string>;
  const sdkDirectories = new Map<string, string>();

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const skeleton = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-uploads-'));
    for (const { variantName: fixtureName, testFileName: testFile } of uploadVariants) {
      const fixture = await buildFixtureModel(join(conformanceFixtures, fixtureName), ['python']);
      const files = await createTestPythonModule().pythonWriter.write(
        graftUploads(skeleton, fixture),
        {
          generatorVersion: '0.0.0-test',
          sdkJson: null,
          dependencyReleases: new Map(),
        },
      );
      const sdkDirectory = join(root, fixtureName);
      writeFiles(sdkDirectory, files);
      writeFiles(sdkDirectory, [
        {
          path: `tests/${testFile}`,
          content: readFileSync(join(testsDirectory, testFile), 'utf8').replace(
            packageNamePlaceholder,
            skeletonPackageName,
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
    'uploads multipart, sends raw and text bodies, and reads binary and text responses under Pydantic v%i',
    async (pydanticMajor) => {
      const report = await runPytest(
        pythons.get(pydanticMajor) ?? '',
        sdkDirectories.get('uploads') ?? '',
      );

      for (const name of [
        'test_a_multipart_upload_sends_the_file_part_and_the_text_parts',
        'test_a_path_parameter_and_a_header_beside_an_upload_are_no_form_fields',
        'test_the_async_twin_sends_a_path_parameter_in_the_path_alone',
        'test_a_path_like_file_is_read_and_named_after_its_file',
        'test_a_call_with_no_file_is_still_multipart',
        'test_an_upload_from_a_stream_is_replayed_by_a_retry',
        'test_the_callers_content_type_is_kept_over_the_multipart_default',
        'test_a_raw_body_is_sent_as_its_bytes_under_the_spec_media_type',
        'test_a_text_body_is_sent_as_its_encoded_string',
        'test_a_binary_response_is_the_bytes_and_asks_for_its_media_type',
        'test_a_binary_response_is_written_to_a_file_through_the_streaming_wrapper',
        'test_the_raw_wrapper_returns_the_binary_response_object',
        'test_a_text_response_is_the_body_as_a_string',
        'test_the_async_twin_uploads_and_sends_a_raw_body',
      ]) {
        expect(report).toContain(`test_uploads.py::${name} PASSED`);
      }
    },
  );

  it.each([2, 1] as const)(
    'writes a multipart list as one part per item under array_format repeat, Pydantic v%i',
    async (pydanticMajor) => {
      const report = await runPytest(
        pythons.get(pydanticMajor) ?? '',
        sdkDirectories.get('uploads-repeat') ?? '',
      );

      expect(report).toContain(
        'test_uploads_repeat.py::test_a_multipart_list_is_one_part_per_item_under_the_repeat_array_format PASSED',
      );
      expect(report).toContain(
        'test_uploads_repeat.py::test_a_list_of_files_is_one_part_per_file_under_the_repeat_array_format PASSED',
      );
    },
  );
});
