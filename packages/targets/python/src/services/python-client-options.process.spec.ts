import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildAuthFixtureModel } from '../../test/auth-fixture-model.js';
import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  type IProcessOutcome,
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
 * Builds a client over a recording transport that answers each call from `statuses`, then 200, with no
 * waiting between attempts: the sync one is `make`, the async one `make_async`.
 */
const scriptHead = [
  'import sys, os, asyncio, inspect',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from acme import Acme, AsyncAcme',
  'def make(statuses, **kwargs):',
  '    seen, queue = [], list(statuses)',
  '    def handler(request):',
  '        seen.append(request)',
  '        return httpx.Response(queue.pop(0) if queue else 200, json={"id": "c1"})',
  '    client = Acme(api_key="k", http_client=httpx.Client(transport=httpx.MockTransport(handler)), **kwargs)',
  '    client._calculate_retry_timeout = lambda *args, **options: 0',
  '    return client, seen',
  'def make_async(statuses, **kwargs):',
  '    seen, queue = [], list(statuses)',
  '    def handler(request):',
  '        seen.append(request)',
  '        return httpx.Response(queue.pop(0) if queue else 200, json={"id": "c1"})',
  '    client = AsyncAcme(api_key="k", http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)), **kwargs)',
  '    client._calculate_retry_timeout = lambda *args, **options: 0',
  '    return client, seen',
];

/**
 * With `client_settings.idempotency.header`: a non-GET call sends one key, `stainless-python-retry-<uuid>`,
 * under the configured header on every attempt; a GET sends none; a caller's key, or an explicit header,
 * is never replaced (F12 contract 7); and only a method that is not a GET takes the keyword.
 */
const idempotencyScript = [
  ...scriptHead,
  'client, seen = make([503, 503, 200])',
  'client.cards.create(name="n")',
  'keys = [request.headers["idempotency-key"] for request in seen]',
  'assert len(keys) == 3 and len(set(keys)) == 1 and keys[0].startswith("stainless-python-retry-"), keys',
  'client, seen = make([])',
  'client.cards.retrieve("c1")',
  'assert "idempotency-key" not in seen[0].headers, seen[0].headers',
  'client, seen = make([503, 503, 200])',
  'client.cards.create(name="n", idempotency_key="k")',
  'assert [request.headers["idempotency-key"] for request in seen] == ["k", "k", "k"]',
  'client, seen = make([])',
  'client.cards.create(name="n", idempotency_key="k", extra_headers={"Idempotency-Key": "h"})',
  'assert seen[0].headers["idempotency-key"] == "h"',
  'assert "idempotency_key" in inspect.signature(client.cards.create).parameters',
  'assert "idempotency_key" not in inspect.signature(client.cards.retrieve).parameters',
  'async def check_async():',
  '    client, seen = make_async([503, 503, 200])',
  '    await client.cards.create(name="n")',
  '    keys = [request.headers["idempotency-key"] for request in seen]',
  '    assert len(keys) == 3 and len(set(keys)) == 1 and keys[0].startswith("stainless-python-retry-"), keys',
  '    await client.cards.create(name="n", idempotency_key="k")',
  '    assert seen[-1].headers["idempotency-key"] == "k"',
  'asyncio.run(check_async())',
].join('\n');

/**
 * By default every attempt carries the six platform headers, the retry count (0, 1, 2), the read
 * timeout (the client's 60 s, or the call's own), the `User-Agent`, and a JSON `Content-Type` on a
 * call with a body; a header the caller names is never overwritten (F12 contract 8, F18 contract 9).
 */
const headersScript = [
  ...scriptHead,
  'client, seen = make([503, 503, 200])',
  'client.cards.retrieve("c1")',
  'assert len(seen) == 3',
  'for index, request in enumerate(seen):',
  '    headers = request.headers',
  '    assert headers["x-stainless-retry-count"] == str(index), headers',
  '    assert headers["x-stainless-read-timeout"] == "60", headers',
  '    assert headers["x-stainless-lang"] == "python" and headers["user-agent"].startswith("Acme/Python "), headers',
  '    for name in ("package-version", "os", "arch", "runtime", "runtime-version"):',
  '        assert headers["x-stainless-" + name], (name, headers)',
  'client, seen = make([])',
  'client.cards.create(name="n")',
  'assert seen[0].headers["content-type"] == "application/json"',
  'client.cards.retrieve("c1", timeout=2)',
  'assert seen[-1].headers["x-stainless-read-timeout"] == "2" and seen[-1].extensions["timeout"]["read"] == 2',
  'client.cards.retrieve("c1", timeout=httpx.Timeout(5, read=7))',
  'assert seen[-1].headers["x-stainless-read-timeout"] == "7" and seen[-1].extensions["timeout"]["read"] == 7',
  'client.cards.retrieve("c1", extra_headers={"X-Stainless-Retry-Count": "9"})',
  'assert seen[-1].headers["x-stainless-retry-count"] == "9"',
  'async def check_async():',
  '    client, seen = make_async([503, 200])',
  '    await client.cards.retrieve("c1", timeout=3)',
  '    assert [request.headers["x-stainless-retry-count"] for request in seen] == ["0", "1"]',
  '    assert seen[0].headers["x-stainless-read-timeout"] == "3" and seen[0].headers["x-stainless-async"] == "async:asyncio"',
  'asyncio.run(check_async())',
].join('\n');

/**
 * With `omit_stainless_headers`, no `X-Stainless-*` header is sent, `X-Stainless-Async` included, and
 * the `User-Agent` stays; a header the caller names is still sent (F18 contract 10).
 */
const quietScript = [
  ...scriptHead,
  'def stainless(request):',
  '    return [name for name in request.headers if name.lower().startswith("x-stainless")]',
  'client, seen = make([503, 200])',
  'client.cards.retrieve("c1", timeout=2)',
  'assert len(seen) == 2 and all(not stainless(request) for request in seen), seen[0].headers',
  'assert all(request.headers["user-agent"].startswith("Acme/Python ") for request in seen)',
  'assert "X-Stainless-Async" not in client.default_headers',
  'client.cards.retrieve("c1", extra_headers={"X-Stainless-Retry-Count": "9"})',
  'assert stainless(seen[-1]) == ["x-stainless-retry-count"] and seen[-1].headers["x-stainless-retry-count"] == "9"',
  'async def check_async():',
  '    client, seen = make_async([])',
  '    await client.cards.retrieve("c1")',
  '    assert not stainless(seen[0]), seen[0].headers',
  'asyncio.run(check_async())',
].join('\n');

/**
 * `ACME_CUSTOM_HEADERS` adds one default header per `Name: value` line, a line with no colon is
 * skipped, and the `default_headers` argument wins (`O _client.py:158-166@b90fe1f`).
 */
const customHeadersScript = [
  ...scriptHead,
  'os.environ["ACME_CUSTOM_HEADERS"] = "X-A: 1\\nX-B: two:parts\\nnot a header\\nX-Dup: env"',
  'client, seen = make([], default_headers={"X-Dup": "arg"})',
  'client.cards.retrieve("c1")',
  'headers = seen[0].headers',
  'assert headers["x-a"] == "1" and headers["x-b"] == "two:parts" and headers["x-dup"] == "arg", headers',
  'assert "not a header" not in headers',
  'async def check_async():',
  '    client, seen = make_async([])',
  '    await client.cards.retrieve("c1")',
  '    assert seen[0].headers["x-a"] == "1" and seen[0].headers["x-dup"] == "env"',
  'asyncio.run(check_async())',
  'del os.environ["ACME_CUSTOM_HEADERS"]',
  'client, seen = make([])',
  'client.cards.retrieve("c1")',
  'assert "x-a" not in seen[0].headers',
].join('\n');

/**
 * The `auth` SDK, logging a call whose query key is `secret_q` and whose header key is `secret_h`:
 * no log line, this client's or httpx's, shows either, and the key is logged as `***`.
 */
const logScript = [
  'import sys',
  'sys.path.insert(0, "src")',
  'import httpx',
  'import acme',
  'client = acme.Conformance(query_key="secret_q", http_client=httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(200, json={"id": "r1"}))))',
  'client.records.search(extra_headers={"X-Api-Key": "secret_h", "X-Other": "visible"})',
].join('\n');

describe('the written headers, timeouts, idempotency and logging, run offline under both Pydantic majors (M5a task 415)', () => {
  let root: string;
  let pythons: Map<1 | 2, string>;
  let logPrefix: string;

  /** Writes one SDK into its own directory under the scratch root. */
  async function writeSdk(name: string, model: ISdkModel): Promise<void> {
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    writeFiles(join(root, name), files);
  }

  /** Runs a script against one SDK, with the log variable set first when a level is given. */
  function run(
    pydanticMajor: 1 | 2,
    name: string,
    script: string,
    logLevel: string | null = null,
  ): Promise<IProcessOutcome> {
    const setLevel =
      logLevel === null
        ? ''
        : `import os; os.environ[${JSON.stringify(`${logPrefix}_LOG`)}] = ${JSON.stringify(logLevel)}
`;
    return spawnCapture(pythons.get(pydanticMajor) ?? '', ['-I', '-c', `${setLevel}${script}`], {
      cwd: join(root, name),
    });
  }

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-client-options-'));
    const resources = await buildFixtureModel(resourcesFixtureDirectory, ['python']);
    const auth = await buildAuthFixtureModel('auth');
    logPrefix = auth.client.environmentVariablePrefix;
    await writeSdk('idempotent', {
      ...resources,
      client: { ...resources.client, idempotencyHeader: 'Idempotency-Key' },
    });
    await writeSdk('quiet', {
      ...resources,
      client: { ...resources.client, isStainlessHeadersOmitted: true },
    });
    await writeSdk('auth', auth);
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([2, 1] as const)(
    'sends one idempotency key across the retries of a non-GET call, under Pydantic v%i',
    async (pydanticMajor) => {
      const result = await run(pydanticMajor, 'idempotent', idempotencyScript);

      expect(result.stderr, result.stderr).toBe('');
      expect(result.status).toBe(0);
    },
  );

  it.each([2, 1] as const)(
    'sends the platform, retry-count, read-timeout, User-Agent and Content-Type headers, under Pydantic v%i',
    async (pydanticMajor) => {
      const result = await run(pydanticMajor, 'idempotent', headersScript);

      expect(result.stderr, result.stderr).toBe('');
      expect(result.status).toBe(0);
    },
  );

  it.each([2, 1] as const)(
    'sends no X-Stainless header under omit_stainless_headers, under Pydantic v%i',
    async (pydanticMajor) => {
      const result = await run(pydanticMajor, 'quiet', quietScript);

      expect(result.stderr, result.stderr).toBe('');
      expect(result.status).toBe(0);
    },
  );

  it.each([2, 1] as const)(
    'reads ACME_CUSTOM_HEADERS, the explicit default_headers winning, under Pydantic v%i',
    async (pydanticMajor) => {
      const result = await run(pydanticMajor, 'idempotent', customHeadersScript);

      expect(result.stderr, result.stderr).toBe('');
      expect(result.status).toBe(0);
    },
  );

  it.each([2, 1] as const)(
    'logs at the level the log variable names, and no credential, under Pydantic v%i',
    async (pydanticMajor) => {
      const quiet = await run(pydanticMajor, 'auth', logScript);
      const debug = await run(pydanticMajor, 'auth', logScript, 'debug');
      const info = await run(pydanticMajor, 'auth', logScript, 'info');

      expect(quiet.status).toBe(0);
      expect(quiet.stderr).toBe('');
      expect(debug.stderr).toContain('Sending HTTP Request: GET');
      expect(debug.stderr).toContain("'X-Api-Key': '***'");
      expect(debug.stderr).toContain("'X-Other': 'visible'");
      expect(info.stderr).toContain('api_key=***');
      expect(info.stderr).not.toContain('Sending HTTP Request');
      for (const output of [debug.stderr, info.stderr]) {
        expect(output).not.toContain('secret_q');
        expect(output).not.toContain('secret_h');
        expect(output).toContain('api_key=***');
      }
    },
  );
});
