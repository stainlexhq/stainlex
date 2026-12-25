import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type ISdkModel, OptionTransportLocation } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  installPython,
  installTimeoutMs,
  repositoryRoot,
  spawnCapture,
  writeFiles,
} from '../../test/python-process.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/** The writer's resource fixture: a GET (`retrieve`) and a POST with a JSON body (`create`). */
const resourcesFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/resources/', import.meta.url),
);

/**
 * The resource fixture with what task 435 writes: an optional `organization` option read from
 * `ACME_ORG_ID` and sent in `Acme-Organization`, a fixed `Acme-Version` default header, the cards
 * resource's `X-Cards` header and a 2 s timeout on `cards.retrieve`.
 */
function withClientCoreShapes(model: ISdkModel): ISdkModel {
  const [apiKey] = model.client.options;
  const [cards] = model.resources;
  if (apiKey === undefined || cards === undefined) {
    throw new Error('the resources fixture has an api_key option and a cards resource');
  }
  const organization = {
    ...apiKey,
    name: 'organization',
    environmentVariable: 'ACME_ORG_ID',
    securitySchemeName: null,
    credentialRole: null,
    isRequired: false,
    transport: { location: OptionTransportLocation.header, name: 'Acme-Organization' },
  };
  const methods = cards.methods.map((method) =>
    method.name === 'retrieve'
      ? { ...method, requestDefaults: { timeoutMs: 2000, maxRetries: null } }
      : method,
  );
  return {
    ...model,
    client: {
      ...model.client,
      options: [apiKey, organization],
      defaultHeaders: [{ name: 'Acme-Version', value: '2024-01-01' }],
    },
    resources: [{ ...cards, methods, defaultHeaders: [{ name: 'X-Cards', value: '1' }] }],
  };
}

/**
 * On the wire: the fixed header and the resource header on every call, the caller's own header
 * winning; the option header only while the option is set, from the argument, the variable or a
 * copy; the method's 2 s timeout while neither the call nor the client sets one, so the client's
 * own timeout wins over the method's, as `A resources/completions.py:387-388@40155da` does.
 */
const clientCoreScript = [
  'import sys, os, asyncio',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from acme import Acme, AsyncAcme',
  'seen = []',
  'def handler(request):',
  '    seen.append(request)',
  '    return httpx.Response(200, json={"id": "c1"})',
  'def make(**kwargs):',
  '    return Acme(api_key="k", http_client=httpx.Client(transport=httpx.MockTransport(handler)), **kwargs)',
  'def read_timeout():',
  '    return seen[-1].headers["x-stainless-read-timeout"], seen[-1].extensions["timeout"]["read"]',
  'client = make()',
  'client.cards.retrieve("c1")',
  'headers = seen[-1].headers',
  'assert headers["acme-version"] == "2024-01-01" and headers["x-cards"] == "1", headers',
  'assert "acme-organization" not in headers, headers',
  'assert read_timeout() == ("2", 2), read_timeout()',
  'client.cards.retrieve("c1", timeout=7, extra_headers={"X-Cards": "2"})',
  'assert seen[-1].headers["x-cards"] == "2" and read_timeout() == ("7", 7), read_timeout()',
  'client.cards.create(name="n")',
  'assert seen[-1].headers["x-cards"] == "1" and read_timeout() == ("60", 60), read_timeout()',
  'make(timeout=5).cards.retrieve("c1")',
  'assert read_timeout() == ("5", 5), read_timeout()',
  'client = make(organization="o")',
  'client.cards.retrieve("c1")',
  'assert seen[-1].headers["acme-organization"] == "o"',
  'client.with_options(max_retries=1).cards.retrieve("c1")',
  'assert seen[-1].headers["acme-organization"] == "o"',
  'os.environ["ACME_ORG_ID"] = "env"',
  'make().cards.retrieve("c1")',
  'assert seen[-1].headers["acme-organization"] == "env"',
  'del os.environ["ACME_ORG_ID"]',
  'async def check_async():',
  '    client = AsyncAcme(api_key="k", organization="a", http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)))',
  '    await client.cards.retrieve("c1")',
  '    headers = seen[-1].headers',
  '    assert headers["x-cards"] == "1" and headers["acme-organization"] == "a" and headers["acme-version"] == "2024-01-01", headers',
  '    assert read_timeout() == ("2", 2), read_timeout()',
  'asyncio.run(check_async())',
].join('\n');

describe('the client options, default headers and method timeout, run offline under both Pydantic majors (M5a task 435)', () => {
  let root: string;
  let pythons: Map<1 | 2, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-client-core-'));
    const model = withClientCoreShapes(
      await buildFixtureModel(resourcesFixtureDirectory, ['python']),
    );
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    writeFiles(join(root, 'sdk'), files);
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([2, 1] as const)(
    'sends the default, option and resource headers and the method timeout, under Pydantic v%i',
    async (pydanticMajor) => {
      const result = await spawnCapture(
        pythons.get(pydanticMajor) ?? '',
        ['-I', '-c', clientCoreScript],
        { cwd: join(root, 'sdk') },
      );

      expect(result.stderr, result.stderr).toBe('');
      expect(result.status).toBe(0);
    },
  );
});
