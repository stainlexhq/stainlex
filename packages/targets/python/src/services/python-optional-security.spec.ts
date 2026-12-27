import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { repositoryRoot } from '../test-support/python-surface.spec-support.js';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/** The vendored Honcho spec and Stainless config: its root security is `[{HTTPBearer: []}, {}]`. */
const honchoDirectory = join(repositoryRoot, 'test', 'fixtures', 'openapi', 'honcho');

/** One file's content. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`no ${path} in the output`);
  }
  return file.content;
}

describe('optional security, a [Bearer, {}] client (M18 task 1430, R51)', () => {
  let directory: string;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'stainlex-honcho-security-'));
    copyFileSync(join(honchoDirectory, 'openapi.json'), join(directory, 'openapi.yml'));
    copyFileSync(join(honchoDirectory, 'stainless.yml'), join(directory, 'stainless.yml'));
    const model = await buildFixtureModel(directory, ['python']);
    files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
  }, 120_000);

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('honcho-python-core-9be4f056: the test client sets the key, as H does (H tests/conftest.py:48,57@9be4f05)', () => {
    const conftest = contentOf(files, 'tests/conftest.py');

    expect(conftest).toMatchSnapshot();
    expect(conftest).toContain('api_key = "My API Key"');
    expect(conftest).toContain(
      'with Honcho(base_url=base_url, api_key=api_key, _strict_response_validation=strict) as client:',
    );
  });

  it('honcho-python-core-9be4f056: the client writes no _validate_headers, as H writes none (H src/honcho_core/_client.py@9be4f05)', () => {
    const client = contentOf(files, 'src/honcho_core/_client.py');

    expect(client).not.toContain('_validate_headers');
    expect(client).not.toContain('Could not resolve authentication method');
  });
});
