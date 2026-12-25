import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { buildModel, typeScriptWriter } from '../test-support/sdk-pipeline.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/acme/m0/', import.meta.url),
);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-optional-security-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

describe('TypeScript tests for a [scheme, {}] root security (M18 task 1430, R51)', () => {
  it('sets the credential in the generated test client: every Stainless test sets one, whatever the root security allows', async () => {
    const spec = readFileSync(join(fixtureDirectory, 'openapi.yml'), 'utf8').replace(
      '  - BearerAuth: []',
      '  - BearerAuth: []\n  - {}',
    );
    const config = readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8').replace(
      'api_key: { type: string,',
      'api_key: { type: string, nullable: true,',
    );
    const model = await buildModel(temporaryDirectory, spec, config);

    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });

    const accountsTest = files.find(({ path }) => path === 'tests/api-resources/accounts.test.ts');
    expect(accountsTest?.content).toContain("apiKey: 'My API Key',");
  });
});
