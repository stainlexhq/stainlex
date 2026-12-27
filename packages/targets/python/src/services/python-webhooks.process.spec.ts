import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  installPython,
  installTimeoutMs,
  repositoryRoot,
  runPytest,
  writeFiles,
} from '../../test/python-process.js';
import {
  createTestPythonModule,
  graftWebhooks,
  skeletonFixtureDirectory,
} from './python-fixture.spec-support.js';

const testsDirectory = fileURLToPath(new URL('../../test/pytest/', import.meta.url));
const webhooksFixture = fileURLToPath(
  new URL('../../../../conformance/fixtures/webhooks/', import.meta.url),
);

/** The tests' stand-in for the package name, and the skeleton fixture's `package_name`. */
const packageNamePlaceholder = /_stainlex_pkg/g;
const skeletonPackageName = 'acme';

describe('the generated webhooks resource, tested offline with pytest (M5a task 416)', () => {
  let root: string;
  let sdkDirectory: string;
  let pythons: Map<1 | 2, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const skeleton = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    const fixture = await buildFixtureModel(webhooksFixture, ['python']);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-webhooks-'));
    sdkDirectory = join(root, 'sdk');
    const files = await createTestPythonModule().pythonWriter.write(
      graftWebhooks(skeleton, fixture, 'webhooks'),
      { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() },
    );
    writeFiles(sdkDirectory, files);
    writeFiles(sdkDirectory, [
      {
        path: 'tests/test_webhooks.py',
        content: readFileSync(join(testsDirectory, 'test_webhooks.py'), 'utf8').replace(
          packageNamePlaceholder,
          skeletonPackageName,
        ),
      },
    ]);
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([2, 1] as const)(
    'verifies through a stand-in for standardwebhooks and parses the events under Pydantic v%i',
    async (pydanticMajor) => {
      const report = await runPytest(pythons.get(pydanticMajor) ?? '', sdkDirectory);

      for (const name of [
        'test_unwrap_verifies_with_the_client_secret_and_returns_the_parsed_json',
        'test_an_explicit_secret_wins_over_the_clients',
        'test_the_secret_is_read_from_its_environment_variable',
        'test_with_options_keeps_the_secret',
        'test_no_secret_anywhere_raises_value_error',
        'test_a_missing_header_raises_value_error',
        'test_a_failed_verification_surfaces_the_librarys_error',
        'test_a_missing_package_names_the_extra',
        'test_parse_verifies_then_builds_the_event',
        'test_parse_unsafe_builds_the_event_without_verifying',
        'test_the_async_twin_verifies_with_plain_methods',
        // Real `whsec_` signatures through the seeded standardwebhooks wheel (task 404).
        'test_real_signature_a_correctly_signed_payload_is_unwrapped',
        'test_real_signature_a_wrong_key_is_refused',
        'test_real_signature_a_stale_timestamp_is_refused',
        'test_real_signature_bytes_payloads_and_http_headers_verify',
      ]) {
        expect(report).toContain(`test_webhooks.py::${name} PASSED`);
      }
    },
  );
});
