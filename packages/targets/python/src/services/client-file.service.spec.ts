import {
  ArrayFormat,
  type IPythonHttpLimitsModel,
  type ISdkModel,
  NestedFormat,
} from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule, skeletonFixtureDirectory } from './python-fixture.spec-support.js';

/** The generator version the specs stamp, so the bytes do not move with stainlex's own version. */
const generatorVersion = '0.0.0-spec';

/** Writes the SDK of a model and returns one file's content. */
async function writeFileOf(model: ISdkModel, path: string): Promise<string> {
  const files: readonly IOutputFile[] = await createTestPythonModule().pythonWriter.write(model, {
    generatorVersion,
    sdkJson: null,
    dependencyReleases: new Map(),
  });
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`no ${path} in the output`);
  }
  return file.content;
}

describe('the written client and package modules (M5a task 411)', () => {
  let model: ISdkModel;
  let multiEnvironmentModel: ISdkModel;

  beforeAll(async () => {
    model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    multiEnvironmentModel = {
      ...model,
      client: {
        ...model.client,
        environments: [
          ...model.client.environments,
          { name: 'sandbox', baseUrl: 'https://sandbox.conformance.invalid' },
        ],
      },
    };
  });

  describe('_client.py', () => {
    it('is the f10 client-core snapshot: both classes, copy, with_options, qs and the status mapper', async () => {
      expect(await writeFileOf(model, 'src/acme/_client.py')).toMatchSnapshot();
    });

    it('reads the base URL from the single environment-variable, else the one environment (no map, no environment argument)', async () => {
      const client = await writeFileOf(model, 'src/acme/_client.py');

      expect(client).toContain('base_url = os.environ.get("ACME_BASE_URL")');
      expect(client).toContain('base_url = "https://production.conformance.invalid"');
      expect(client).not.toContain('ENVIRONMENTS');
      expect(client).not.toContain('environment:');
    });

    it('writes the observed missing-credential message for the sync and async constructors', async () => {
      const client = await writeFileOf(model, 'src/acme/_client.py');
      const message =
        '"The api_key client option must be set either by passing api_key to the client or by setting the ACME_API_KEY environment variable"';

      expect(client.split(message)).toHaveLength(3);
    });

    it('writes the async twin: the base class, the async resource class and the sniffio header', async () => {
      const client = await writeFileOf(model, 'src/acme/_client.py');

      expect(client).toContain('class AsyncAcme(AsyncAPIClient):');
      expect(client).toContain('def cards(self) -> AsyncCardsResource:');
      expect(client).toContain('"X-Stainless-Async": f"async:{get_async_library()}"');
      expect(client).toContain('"X-Stainless-Async": "false"');
      expect(client).toContain('http_client: httpx.AsyncClient | None = None');
    });

    it('writes with_options as copy, with the two mutual-exclusion errors and the shared http_client', async () => {
      const client = await writeFileOf(model, 'src/acme/_client.py');

      expect(client.split('    with_options = copy')).toHaveLength(3);
      expect(client).toContain(
        'raise ValueError("The `default_headers` and `set_default_headers` arguments are mutually exclusive")',
      );
      expect(client).toContain(
        'raise ValueError("The `default_query` and `set_default_query` arguments are mutually exclusive")',
      );
      expect(client).toContain('http_client = http_client or self._client');
    });

    it('writes the environment argument, the map and the four-step resolution for two environments', async () => {
      const client = await writeFileOf(multiEnvironmentModel, 'src/acme/_client.py');

      expect(client).toContain(
        'ENVIRONMENTS: Dict[str, str] = {\n    "production": "https://production.conformance.invalid",\n    "sandbox": "https://sandbox.conformance.invalid",\n}',
      );
      expect(client).toContain(
        'environment: Literal["production", "sandbox"] | NotGiven = not_given',
      );
      expect(client).toContain('base_url: str | httpx.URL | None | NotGiven = not_given');
      expect(client).toContain('Ambiguous URL; The `ACME_BASE_URL` env var and the `environment`');
      expect(client).toContain('raise ValueError(f"Unknown environment: {environment}") from exc');
      expect(client).toContain('self._environment = environment = "production"');
      expect(client).toContain('environment=environment or self._environment,');
      expect(client).toContain('"ENVIRONMENTS",');
    });
  });

  describe('qs', () => {
    it('is comma and brackets when query_settings is not set', async () => {
      expect(await writeFileOf(model, 'src/acme/_client.py')).toContain(
        'return Querystring(array_format="comma", nested_format="brackets")',
      );
    });

    it('is the configured format when query_settings sets one', async () => {
      const configured: ISdkModel = {
        ...model,
        querySettings: {
          ...model.querySettings,
          arrayFormat: ArrayFormat.repeat,
          nestedFormat: NestedFormat.dots,
        },
      };

      expect(await writeFileOf(configured, 'src/acme/_client.py')).toContain(
        'return Querystring(array_format="repeat", nested_format="dots")',
      );
    });
  });

  describe('_constants.py and __init__.py', () => {
    it.each([
      [
        60_000,
        '# default timeout is 1 minute\nDEFAULT_TIMEOUT = httpx.Timeout(timeout=60, connect=5.0)\n',
      ],
      [
        600_000,
        '# default timeout is 10 minutes\nDEFAULT_TIMEOUT = httpx.Timeout(timeout=600, connect=5.0)\n',
      ],
    ])('writes the observed comment over a %i ms default timeout', async (timeoutMs, expected) => {
      const timed: ISdkModel = { ...model, client: { ...model.client, timeoutMs } };

      expect(await writeFileOf(timed, 'src/acme/_constants.py')).toContain(expected);
    });

    it('writes no comment over a default timeout no reference words', async () => {
      const timed: ISdkModel = { ...model, client: { ...model.client, timeoutMs: 30_000 } };
      const constants = await writeFileOf(timed, 'src/acme/_constants.py');

      expect(constants).toContain('\nDEFAULT_TIMEOUT = httpx.Timeout(timeout=30, connect=5.0)\n');
      expect(constants).not.toContain('default timeout is');
    });

    it('writes the stock limits when default_http_limits is not set', async () => {
      expect(await writeFileOf(model, 'src/acme/_constants.py')).toContain(
        'DEFAULT_CONNECTION_LIMITS = httpx.Limits(max_connections=100, max_keepalive_connections=20)\n',
      );
    });

    it('writes each limit default_http_limits sets, and keeps the stock value of the others', async () => {
      const limited = (defaultHttpLimits: IPythonHttpLimitsModel): ISdkModel => ({
        ...model,
        pythonTarget: { target: 'python', packageName: 'acme', defaultHttpLimits },
      });

      expect(
        await writeFileOf(
          limited({ maxConnections: 10, maxKeepaliveConnections: 2, keepaliveExpiry: 30 }),
          'src/acme/_constants.py',
        ),
      ).toContain(
        'DEFAULT_CONNECTION_LIMITS = httpx.Limits(max_connections=10, max_keepalive_connections=2, keepalive_expiry=30)\n',
      );
      expect(await writeFileOf(limited({ maxConnections: 7 }), 'src/acme/_constants.py')).toContain(
        'DEFAULT_CONNECTION_LIMITS = httpx.Limits(max_connections=7, max_keepalive_connections=20)\n',
      );
    });

    it('re-exports the clients, the constants and the default httpx clients from the package root', async () => {
      const packageRoot = await writeFileOf(model, 'src/acme/__init__.py');

      for (const name of [
        'AsyncAcme',
        'AsyncClient',
        'Timeout',
        'RequestOptions',
        'DEFAULT_TIMEOUT',
        'DEFAULT_MAX_RETRIES',
        'DEFAULT_CONNECTION_LIMITS',
        'DefaultHttpxClient',
        'DefaultAsyncHttpxClient',
        'DefaultAioHttpClient',
      ]) {
        expect(packageRoot, name).toContain(`${name} as ${name}`);
        expect(packageRoot, name).toContain(`"${name}"`);
      }
      expect(packageRoot).not.toContain('ENVIRONMENTS');
    });

    it('re-exports ENVIRONMENTS only for a client with named environments', async () => {
      expect(await writeFileOf(multiEnvironmentModel, 'src/acme/__init__.py')).toContain(
        'ENVIRONMENTS as ENVIRONMENTS',
      );
    });
  });
});
