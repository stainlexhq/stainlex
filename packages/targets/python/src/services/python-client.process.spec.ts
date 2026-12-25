import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ISdkModel } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  execFileText,
  installPython,
  installTimeoutMs,
  repositoryRoot,
  writeFiles,
} from '../../test/python-process.js';
import { createTestPythonModule, skeletonFixtureDirectory } from './python-fixture.spec-support.js';

/**
 * What the check runs against a real build with one environment, through an httpx transport that
 * records every request:
 * - a missing credential raises the package's error with the observed message;
 * - the base URL is the argument, else `ACME_BASE_URL`, else the one environment's URL;
 * - `qs` is comma and brackets, the default of an SDK with no `query_settings`;
 * - `with_options` returns a new client of the same class that shares the connection pool, keeps what
 *   it is not given and refuses a `default_*` argument with its `set_default_*` partner;
 * - both clients send the bearer credential and `X-Stainless-Async`, and the default read timeout
 *   header says `60`, not `60.0` (`O _constants.py:8@b90fe1f`);
 * - the package root re-exports the constants, the default httpx clients and the lazy `resources`,
 *   and its exports say they live in the package.
 */
const singleEnvironmentScript = [
  'import os, sys, asyncio',
  'sys.path.insert(0, "src")',
  'import httpx',
  'import acme',
  'from acme import Acme, AsyncAcme, Client, AsyncClient, AcmeError, DEFAULT_TIMEOUT, DEFAULT_MAX_RETRIES, DEFAULT_CONNECTION_LIMITS, DefaultHttpxClient, DefaultAsyncHttpxClient, DefaultAioHttpClient, Timeout, RequestOptions',
  'assert Client is Acme and AsyncClient is AsyncAcme',
  'assert not hasattr(acme, "ENVIRONMENTS")',
  'os.environ.pop("ACME_API_KEY", None)',
  'os.environ.pop("ACME_BASE_URL", None)',
  'try:',
  '    Acme()',
  'except AcmeError as error:',
  '    assert str(error) == "The api_key client option must be set either by passing api_key to the client or by setting the ACME_API_KEY environment variable", error',
  'else:',
  '    raise AssertionError("a missing credential was accepted")',
  'os.environ["ACME_API_KEY"] = "envkey"',
  'client = Acme()',
  'assert client.api_key == "envkey"',
  'assert str(client.base_url) == "https://production.conformance.invalid", client.base_url',
  'os.environ["ACME_BASE_URL"] = "https://env.invalid"',
  'assert str(Acme().base_url) == "https://env.invalid"',
  'assert str(Acme(base_url="https://arg.invalid").base_url) == "https://arg.invalid"',
  'client = Acme()',
  'assert client.qs.array_format == "comma" and client.qs.nested_format == "brackets", (client.qs.array_format, client.qs.nested_format)',
  'assert client.default_headers["X-Stainless-Async"] == "false"',
  'copy = client.with_options(timeout=10, max_retries=5)',
  'assert copy is not client and type(copy) is Acme and copy._client is client._client',
  'assert copy.timeout == 10 and copy.max_retries == 5 and copy.api_key == "envkey" and client.max_retries == DEFAULT_MAX_RETRIES',
  'assert Acme.with_options is Acme.copy',
  'added = client.copy(default_headers={"x-a": "1"}).copy(default_headers={"x-b": "2"})',
  'assert added.default_headers["x-a"] == "1" and added.default_headers["x-b"] == "2"',
  'replaced = added.copy(set_default_headers={"x-c": "3"})',
  'assert "x-a" not in replaced.default_headers and replaced.default_headers["x-c"] == "3"',
  'for exclusive in ({"default_headers": {}, "set_default_headers": {}}, {"default_query": {}, "set_default_query": {}}):',
  '    try:',
  '        client.copy(**exclusive)',
  '    except ValueError as error:',
  '        assert "mutually exclusive" in str(error), error',
  '    else:',
  '        raise AssertionError("mutually exclusive arguments were accepted")',
  'sent = []',
  'def answer(request):',
  '    sent.append(request)',
  '    return httpx.Response(200, json={"id": "c1"})',
  'sync_client = Acme(api_key="k", http_client=httpx.Client(transport=httpx.MockTransport(answer)))',
  'sync_client.cards.retrieve("c1")',
  'assert sent[-1].headers["authorization"] == "Bearer k" and sent[-1].headers["x-stainless-async"] == "false", sent[-1].headers',
  'assert sent[-1].headers["x-stainless-read-timeout"] == "60", sent[-1].headers',
  'raw = sync_client.with_raw_response.cards.retrieve("c1")',
  'assert isinstance(raw, acme.APIResponse) and raw.parse().id == "c1", raw',
  'assert type(sync_client.with_streaming_response).__name__ == "AcmeWithStreamedResponse"',
  'assert type(sync_client.with_raw_response).__name__ == "AcmeWithRawResponse"',
  'async def check_async():',
  '    async_client = AsyncAcme(api_key="k", http_client=httpx.AsyncClient(transport=httpx.MockTransport(answer)))',
  '    await async_client.cards.retrieve("c1")',
  '    assert sent[-1].headers["authorization"] == "Bearer k" and sent[-1].headers["x-stainless-async"] == "async:asyncio", sent[-1].headers',
  '    raw = await async_client.with_raw_response.cards.retrieve("c1")',
  '    assert isinstance(raw, acme.AsyncAPIResponse) and (await raw.parse()).id == "c1", raw',
  '    assert type(async_client.with_streaming_response).__name__ == "AsyncAcmeWithStreamedResponse"',
  '    assert type(async_client.with_options(timeout=3)) is AsyncAcme',
  '    assert async_client.with_options(timeout=3)._client is async_client._client',
  'asyncio.run(check_async())',
  'assert DEFAULT_TIMEOUT.read == 60 and DEFAULT_TIMEOUT.connect == 5.0',
  'assert DEFAULT_CONNECTION_LIMITS.max_connections == 100 and DEFAULT_CONNECTION_LIMITS.max_keepalive_connections == 20',
  'assert issubclass(DefaultHttpxClient, httpx.Client) and issubclass(DefaultAsyncHttpxClient, httpx.AsyncClient)',
  'assert acme.resources.CardsResource.__name__ == "CardsResource" and acme.types.Card.__name__ == "Card"',
  'assert acme.Stream and acme.AsyncStream and issubclass(acme.APIResponseValidationError, acme.APIError)',
  'assert acme.NotFoundError.__module__ == "acme" and acme.Acme.__module__ == "acme"',
  'print("client ok")',
].join('\n');

/**
 * What the check runs against a real build with two environments: the `ENVIRONMENTS` map, the
 * `environment` argument, its resolution order (a given `base_url`, a given `environment`,
 * `ACME_BASE_URL`, the first environment), the ambiguity error and the unknown-name error, and a copy
 * keeping its base URL.
 */
const multipleEnvironmentsScript = [
  'import os, sys',
  'sys.path.insert(0, "src")',
  'import acme',
  'from acme import Acme',
  'os.environ.pop("ACME_BASE_URL", None)',
  'assert acme.ENVIRONMENTS == {"production": "https://production.conformance.invalid", "sandbox": "https://sandbox.conformance.invalid"}',
  'assert list(acme.ENVIRONMENTS) == ["production", "sandbox"]',
  'default = Acme(api_key="k")',
  'assert str(default.base_url) == "https://production.conformance.invalid" and default._environment == "production"',
  'assert str(Acme(api_key="k", environment="sandbox").base_url) == "https://sandbox.conformance.invalid"',
  'try:',
  '    Acme(api_key="k", environment="nope")',
  'except ValueError as error:',
  '    assert str(error) == "Unknown environment: nope", error',
  'else:',
  '    raise AssertionError("an unknown environment was accepted")',
  'os.environ["ACME_BASE_URL"] = "https://env.invalid"',
  'assert str(Acme(api_key="k").base_url) == "https://env.invalid"',
  'try:',
  '    Acme(api_key="k", environment="sandbox")',
  'except ValueError as error:',
  '    assert str(error).startswith("Ambiguous URL; The `ACME_BASE_URL` env var and the `environment` argument are given."), error',
  'else:',
  '    raise AssertionError("an ambiguous URL was accepted")',
  'assert str(Acme(api_key="k", environment="sandbox", base_url=None).base_url) == "https://sandbox.conformance.invalid"',
  'assert str(Acme(api_key="k", environment="sandbox", base_url="https://arg.invalid").base_url) == "https://arg.invalid"',
  'os.environ.pop("ACME_BASE_URL")',
  'sandbox = Acme(api_key="k", environment="sandbox")',
  'assert str(sandbox.copy().base_url) == "https://sandbox.conformance.invalid" and sandbox.copy()._environment == "sandbox"',
  'assert str(sandbox.copy(environment="production").base_url) == "https://sandbox.conformance.invalid"',
  'print("environments ok")',
].join('\n');

/** Adds a second environment to the skeleton model. */
function withSandboxEnvironment(model: ISdkModel): ISdkModel {
  return {
    ...model,
    client: {
      ...model.client,
      environments: [
        ...model.client.environments,
        { name: 'sandbox', baseUrl: 'https://sandbox.conformance.invalid' },
      ],
    },
  };
}

describe('the written client, run offline under both Pydantic majors (M5a task 411)', () => {
  let root: string;
  let pythons: Map<1 | 2, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-client-'));
    const { pythonWriter } = createTestPythonModule();
    const generatorVersion = '0.0.0-spec';
    writeFiles(
      join(root, 'single'),
      await pythonWriter.write(model, {
        generatorVersion,
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    );
    writeFiles(
      join(root, 'multiple'),
      await pythonWriter.write(withSandboxEnvironment(model), {
        generatorVersion,
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    );
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Runs a script in a build's folder, with no `ACME_*` variable of the test process visible. */
  async function run(pydanticMajor: 1 | 2, build: string, script: string): Promise<string> {
    const { stdout } = await execFileText(pythons.get(pydanticMajor) ?? '', ['-I', '-c', script], {
      cwd: join(root, build),
    });
    return stdout;
  }

  it.each([2, 1] as const)(
    'reads the credential and base URL, copies with with_options, and re-exports the package root, under Pydantic v%i',
    async (pydanticMajor) => {
      expect(await run(pydanticMajor, 'single', singleEnvironmentScript)).toContain('client ok');
    },
  );

  it.each([2, 1] as const)(
    'resolves the environment argument, the variable and the base URL in order, under Pydantic v%i',
    async (pydanticMajor) => {
      expect(await run(pydanticMajor, 'multiple', multipleEnvironmentsScript)).toContain(
        'environments ok',
      );
    },
  );
});
