import { type ISdkModel, ParameterLocation } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule, skeletonFixtureDirectory } from './python-fixture.spec-support.js';

/** The generator version the specs stamp, so the bytes do not move with stainlex's own version. */
const generatorVersion = '0.0.0-spec';

/** Writes the SDK of a model. */
function writeSdk(model: ISdkModel): Promise<readonly IOutputFile[]> {
  return createTestPythonModule().pythonWriter.write(model, {
    generatorVersion,
    sdkJson: null,
    dependencyReleases: new Map(),
  });
}

/** One file's content. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`no ${path} in the output`);
  }
  return file.content;
}

/**
 * The client-core model with `cards.retrieve` turned into a method with no path parameter: its
 * `card_id` sent as a required query parameter instead.
 */
function withoutPathParameters(model: ISdkModel): ISdkModel {
  return {
    ...model,
    resources: model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map((method) => ({
        ...method,
        path: '/cards',
        paramsTypeName: 'CardRetrieveParams',
        parameters: method.parameters.map((parameter) => ({
          ...parameter,
          location: ParameterLocation.query,
          isPositional: false,
        })),
      })),
    })),
  };
}

describe('the generated tests (M5a task 421)', () => {
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    files = await writeSdk(model);
  });

  it('is the client-core snapshot of tests/api_resources/test_cards.py', () => {
    expect(contentOf(files, 'tests/api_resources/test_cards.py')).toMatchSnapshot();
  });

  it('is the client-core snapshot of tests/conftest.py, the option constant filled', () => {
    const conftest = contentOf(files, 'tests/conftest.py');

    expect(conftest).toMatchSnapshot();
    expect(conftest).toContain('api_key = "My API Key"');
    expect(conftest).toContain(
      'base_url = os.environ.get("TEST_API_BASE_URL", "http://127.0.0.1:4010")',
    );
  });

  it('banners conftest.py and the package files, and leaves utils.py and test_client.py bare', () => {
    const banner = '# File generated from our OpenAPI spec by stainlex';

    for (const path of [
      'tests/__init__.py',
      'tests/api_resources/__init__.py',
      'tests/conftest.py',
    ]) {
      expect(contentOf(files, path).startsWith(banner)).toBe(true);
    }
    for (const path of ['tests/utils.py', 'tests/test_client.py']) {
      expect(contentOf(files, path)).not.toContain(banner);
    }
  });

  it('fills every slot of test_client.py: the client, the package, the option and the env prefix', () => {
    const testClient = contentOf(files, 'tests/test_client.py');

    expect(testClient).toContain('class TestAcme:');
    expect(testClient).toContain('class TestAsyncAcme:');
    expect(testClient).toContain('ACME_BASE_URL=');
    expect(testClient).not.toMatch(/__\w+__(?<!__future__)(?<!__init__)/);
    expect(contentOf(files, 'tests/utils.py')).toContain('from acme._models import BaseModel');
  });

  it('writes the path-param test only for a method with path params', async () => {
    expect(contentOf(files, 'tests/api_resources/test_cards.py')).toContain(
      'def test_path_params_retrieve(self, client: Acme) -> None:',
    );

    const queryOnly = contentOf(
      await writeSdk(withoutPathParameters(model)),
      'tests/api_resources/test_cards.py',
    );

    expect(queryOnly).toContain('def test_method_retrieve(self, client: Acme) -> None:');
    expect(queryOnly).toContain('card_id="card_id",');
    expect(queryOnly).not.toContain('test_path_params_');
  });
});
