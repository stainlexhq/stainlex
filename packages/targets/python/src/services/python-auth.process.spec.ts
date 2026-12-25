import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import {
  execFileText,
  installPython,
  installTimeoutMs,
  repositoryRoot,
  writeFiles,
} from '../../test/python-process.js';
import {
  buildAuthFixtureModel,
  withBasicScheme,
  withoutPerEndpointSecurity,
} from '../../test/auth-fixture-model.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/** The two lines every script starts with: the written package on the path, and a recording transport. */
const scriptHead = [
  'import sys, asyncio, threading, time',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from acme import Conformance, AsyncConformance, ConformanceError, AuthenticationError, Omit',
  'sent = []',
  'def answer(request):',
  '    sent.append(request)',
  '    return httpx.Response(200, json={"id": "r1"})',
  'def client(**credentials):',
  '    return Conformance(http_client=httpx.Client(transport=httpx.MockTransport(answer)), **credentials)',
];

/**
 * What the check runs against the `auth` fixture (edition 2026-01-30, per-endpoint security): each
 * endpoint sends only the first alternative of its own security whose credentials are set (F11
 * contract 5, acceptance 2 and 3); with none met and no `{}` the client refuses before sending; a
 * URL of no endpoint sends everything set.
 */
const perEndpointScript = [
  ...scriptHead,
  'every = client(api_key="k", bearer_token="b", query_key="q")',
  'every.records.retrieve("r1")',
  'headers = sent[-1].headers',
  'assert headers["authorization"] == "Bearer b" and "x-api-key" not in headers, headers',
  'assert "api_key" not in sent[-1].url.params, sent[-1].url',
  'every.records.list()',
  'assert "authorization" not in sent[-1].headers and "x-api-key" not in sent[-1].headers, sent[-1].headers',
  'every.records.search()',
  'assert sent[-1].url.params["api_key"] == "q" and "authorization" not in sent[-1].headers, sent[-1].url',
  'count = len(sent)',
  'try:',
  '    client(bearer_token="b").records.search()',
  'except ConformanceError as error:',
  '    assert "query_key" in str(error), error',
  'else:',
  '    raise AssertionError("an endpoint with no credential was sent")',
  'assert len(sent) == count',
  'client(api_key="k").records.list()',
  'assert "x-api-key" not in sent[-1].headers',
  'every.records.retrieve("search")',
  'assert sent[-1].headers["authorization"] == "Bearer b" and "api_key" not in sent[-1].url.params, sent[-1].url',
  'every.get("/custom", cast_to=httpx.Response)',
  'assert sent[-1].headers["x-api-key"] == "k" and sent[-1].headers["authorization"] == "Bearer b", sent[-1].headers',
  'assert sent[-1].url.params["api_key"] == "q"',
  'copy = every.with_options(timeout=3)',
  'assert copy.api_key == "k" and copy.bearer_token == "b" and copy.query_key == "q"',
  'print("per-endpoint ok")',
].join('\n');

/**
 * What the check runs against `auth-legacy` (edition 2025-10-08): every credential set is sent on
 * every request, with the scheme keyword; with none set, and none omitted, `_validate_headers`
 * raises A's `TypeError`.
 */
const legacyScript = [
  ...scriptHead,
  'both = client(api_key="k", bearer_token="b")',
  'both.records.retrieve("r1")',
  'assert sent[-1].headers["x-api-key"] == "k" and sent[-1].headers["authorization"] == "Token b", sent[-1].headers',
  'client(api_key="k").records.retrieve("r1")',
  'assert sent[-1].headers["x-api-key"] == "k" and "authorization" not in sent[-1].headers',
  'try:',
  '    client().records.retrieve("r1")',
  'except TypeError as error:',
  '    assert "Expected either api_key or bearer_token to be set" in str(error), error',
  'else:',
  '    raise AssertionError("a call with no credential was sent")',
  'count = len(sent)',
  'client().records.retrieve("r1", extra_headers={"Authorization": Omit()})',
  'assert len(sent) == count + 1 and "authorization" not in sent[-1].headers',
  'print("legacy ok")',
].join('\n');

/** The token route and the API route of the `auth-oauth` fixture, one mock for every script. */
const oauthHead = [
  'import sys, asyncio, threading, time, json',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from acme import Conformance, AsyncConformance, AuthenticationError, InternalServerError',
  'tokens, calls = [], []',
  'lock = threading.Lock()',
  'plan = {"expires_in": 3600, "token_statuses": [], "api_statuses": []}',
  'def answer(request):',
  '    if request.url.host == "auth.conformance.invalid":',
  '        with lock:',
  '            tokens.append(request)',
  '            number = len(tokens)',
  '            status = plan["token_statuses"].pop(0) if plan["token_statuses"] else 200',
  '        time.sleep(0.2)',
  '        if status != 200:',
  '            return httpx.Response(status, json={"error": "later"})',
  '        return httpx.Response(200, json={"access_token": f"tok{number}", "expires_in": plan["expires_in"]})',
  '    with lock:',
  '        calls.append(request)',
  '        status = plan["api_statuses"].pop(0) if plan["api_statuses"] else 200',
  '    return httpx.Response(status, json={"id": "r1"})',
  'def sync_client(**credentials):',
  '    return Conformance(client_id="cid", client_secret="csecret", http_client=httpx.Client(transport=httpx.MockTransport(answer)), **credentials)',
  'def async_client(**credentials):',
  '    return AsyncConformance(client_id="cid", client_secret="csecret", http_client=httpx.AsyncClient(transport=httpx.MockTransport(answer)), **credentials)',
];

/**
 * What the check runs against `auth-oauth` (F11 contract 6, acceptance 4 and 5): the token request
 * is made once for ten concurrent first calls, sync and async, and its form, its Basic
 * authorization and the absence of the client's other credentials are the contract's; a token
 * ageing out is fetched again; a token endpoint answering 503 twice succeeds after two retries.
 */
const tokenScript = [
  ...oauthHead,
  'def check_request():',
  '    request = tokens[0]',
  '    assert request.method == "POST" and str(request.url) == "https://auth.conformance.invalid/oauth/token", request.url',
  '    assert request.content == b"grant_type=client_credentials&scope=read", request.content',
  '    assert request.headers["authorization"] == "Basic Y2lkOmNzZWNyZXQ=", request.headers',
  '    assert request.headers["content-type"] == "application/x-www-form-urlencoded", request.headers',
  '    assert "x-api-key" not in request.headers, request.headers',
  'one = sync_client(api_key="k")',
  'threads = [threading.Thread(target=lambda: one.records.retrieve("r1")) for _ in range(10)]',
  '[thread.start() for thread in threads]',
  '[thread.join() for thread in threads]',
  'assert len(tokens) == 1 and len(calls) == 10, (len(tokens), len(calls))',
  'check_request()',
  'assert all(call.headers["authorization"] == "Bearer tok1" and "x-api-key" not in call.headers for call in calls), calls[0].headers',
  'one.records.retrieve("r1")',
  'assert len(tokens) == 1, "a fresh token is reused"',
  'tokens.clear(); calls.clear()',
  'async def check_async():',
  '    two = async_client()',
  '    await asyncio.gather(*[two.records.retrieve("r1") for _ in range(10)])',
  '    assert len(tokens) == 1 and len(calls) == 10, (len(tokens), len(calls))',
  '    assert all(call.headers["authorization"] == "Bearer tok1" for call in calls)',
  'asyncio.run(check_async())',
  'tokens.clear(); calls.clear()',
  'plan["expires_in"] = 31',
  'aging = sync_client()',
  'aging.records.retrieve("r1")',
  'aging.records.retrieve("r1")',
  'assert len(tokens) == 1',
  'time.sleep(1.5)',
  'aging.records.retrieve("r1")',
  'assert len(tokens) == 2 and calls[-1].headers["authorization"] == "Bearer tok2", (len(tokens), calls[-1].headers)',
  'tokens.clear(); calls.clear()',
  'plan["expires_in"] = 3600',
  'plan["token_statuses"] = [503, 503]',
  'sync_client().records.retrieve("r1")',
  'assert [request.headers["x-stainless-retry-count"] for request in tokens] == ["0", "1", "2"], tokens',
  'assert calls[-1].headers["authorization"] == "Bearer tok3", calls[-1].headers',
  'print("tokens ok")',
].join('\n');

/**
 * What the check runs against `auth-oauth` for a rejected token (F11 contract 6): a 401 to a call
 * that sent a token discards it and sends the call once more with a fresh one; a second 401 is
 * `AuthenticationError`; a caller's own `Authorization` header is left alone and replayed never.
 */
const replayScript = [
  ...oauthHead,
  'plan["api_statuses"] = [401]',
  'client = sync_client()',
  'client.records.retrieve("r1")',
  'assert len(tokens) == 2 and len(calls) == 2, (len(tokens), len(calls))',
  'assert [call.headers["authorization"] for call in calls] == ["Bearer tok1", "Bearer tok2"], calls',
  'assert [call.headers["x-stainless-retry-count"] for call in calls] == ["0", "0"]',
  'tokens.clear(); calls.clear()',
  'plan["api_statuses"] = [401, 401]',
  'try:',
  '    sync_client().records.retrieve("r1")',
  'except AuthenticationError:',
  '    pass',
  'else:',
  '    raise AssertionError("a second 401 was accepted")',
  'assert len(tokens) == 2 and len(calls) == 2, (len(tokens), len(calls))',
  'tokens.clear(); calls.clear()',
  'plan["api_statuses"] = [401]',
  'try:',
  '    sync_client().records.retrieve("r1", extra_headers={"Authorization": "Bearer mine"})',
  'except AuthenticationError:',
  '    pass',
  'else:',
  '    raise AssertionError("a caller\'s own header was replayed")',
  'assert len(tokens) == 0 and len(calls) == 1, (len(tokens), len(calls))',
  'tokens.clear(); calls.clear()',
  'plan["api_statuses"] = [401]',
  'async def check_async():',
  '    await async_client().records.retrieve("r1")',
  '    assert len(tokens) == 2 and len(calls) == 2, (len(tokens), len(calls))',
  'asyncio.run(check_async())',
  'tokens.clear(); calls.clear()',
  'plan["token_statuses"] = [500, 500, 500]',
  'try:',
  '    sync_client(api_key="k").records.retrieve("r1")',
  'except InternalServerError:',
  '    pass',
  'else:',
  '    raise AssertionError("an unreachable token endpoint was accepted")',
  'assert len(tokens) == 3 and len(calls) == 0, (len(tokens), len(calls))',
  'print("replay ok")',
].join('\n');

/**
 * What the check runs against `auth-oauth` with per-endpoint security off and every credential
 * nullable: a client given only `client_id` and `client_secret` is authenticated by the token, so
 * `_validate_headers` accepts it; with the key too both are sent, and the token request leaves the key
 * out; with nothing set the call is refused.
 */
const legacyOauthScript = [
  ...oauthHead,
  'only_oauth = sync_client()',
  'only_oauth.records.retrieve("r1")',
  'assert calls[-1].headers["authorization"] == "Bearer tok1" and "x-api-key" not in calls[-1].headers, calls[-1].headers',
  'tokens.clear(); calls.clear()',
  'both = sync_client(api_key="k")',
  'both.records.retrieve("r1")',
  'assert calls[-1].headers["x-api-key"] == "k" and calls[-1].headers["authorization"] == "Bearer tok1"',
  'assert "x-api-key" not in tokens[0].headers, tokens[0].headers',
  'bare = Conformance(http_client=httpx.Client(transport=httpx.MockTransport(answer)))',
  'try:',
  '    bare.records.retrieve("r1")',
  'except TypeError as error:',
  '    assert "client_id and client_secret" in str(error), error',
  'else:',
  '    raise AssertionError("a call with no credential was sent")',
  'print("legacy oauth ok")',
].join('\n');

/**
 * What the check runs against `auth-oauth` for a replay after a retried 5xx (F11 contract 6): the
 * replay keeps the retry count of the rejected attempt and continues the remaining budget, so a 401
 * after one retry is replayed with count 1 and one retry left, and a replay that keeps failing stops
 * after the budget. A POST keeps its idempotency key across the replay.
 */
const replayBudgetScript = [
  ...oauthHead,
  'plan["api_statuses"] = [503, 401]',
  'sync_client().records.retrieve("r1")',
  'assert [call.headers["x-stainless-retry-count"] for call in calls] == ["0", "1", "1"], [call.headers for call in calls]',
  'assert len(tokens) == 2, len(tokens)',
  'tokens.clear(); calls.clear()',
  'plan["api_statuses"] = [503, 401, 503, 503, 503]',
  'try:',
  '    sync_client().records.retrieve("r1")',
  'except InternalServerError:',
  '    pass',
  'else:',
  '    raise AssertionError("a replay outlasted the budget")',
  'assert [call.headers["x-stainless-retry-count"] for call in calls] == ["0", "1", "1", "2"], [call.headers for call in calls]',
  'tokens.clear(); calls.clear()',
  'plan["api_statuses"] = [401]',
  'poster = sync_client()',
  'poster._idempotency_header = "Idempotency-Key"',
  'poster.post("/records", cast_to=httpx.Response, body={})',
  'assert len(calls) == 2 and calls[0].headers["idempotency-key"] == calls[1].headers["idempotency-key"], calls',
  'print("replay budget ok")',
].join('\n');

/** What the check runs against a basic scheme: `Basic base64(username:password)`, or the keyword and the pair as they are. */
const basicScript = (expected: string): string =>
  [
    ...scriptHead,
    'client(username="u", password="p").records.retrieve("r1")',
    `assert sent[-1].headers["authorization"] == ${JSON.stringify(expected)}, sent[-1].headers`,
    'client(username="u").records.retrieve("r1", extra_headers={"Authorization": Omit()})',
    'assert "authorization" not in sent[-1].headers',
    'print("basic ok")',
  ].join('\n');

describe('the written authentication, run offline under both Pydantic majors (M5a task 414)', () => {
  let root: string;
  let pythons: Map<1 | 2, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-auth-'));
    const { pythonWriter } = createTestPythonModule();
    const models = new Map([
      ['auth', await buildAuthFixtureModel('auth')],
      ['auth-legacy', await buildAuthFixtureModel('auth-legacy')],
      ['auth-oauth', await buildAuthFixtureModel('auth-oauth')],
    ]);
    const legacy = models.get('auth-legacy');
    const oauth = models.get('auth-oauth');
    if (legacy === undefined || oauth === undefined) {
      throw new Error('the fixtures are built');
    }
    models.set('auth-oauth-legacy', withoutPerEndpointSecurity(oauth));
    models.set('basic', withBasicScheme(legacy, { authKeyword: null, isBase64Disabled: false }));
    models.set(
      'basic-raw',
      withBasicScheme(legacy, { authKeyword: 'Plain', isBase64Disabled: true }),
    );
    for (const [name, model] of models) {
      writeFiles(
        join(root, name),
        await pythonWriter.write(model, {
          generatorVersion: '0.0.0-spec',
          sdkJson: null,
          dependencyReleases: new Map(),
        }),
      );
    }
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Runs a script in a build's folder. */
  async function run(pydanticMajor: 1 | 2, build: string, script: string): Promise<string> {
    const { stdout } = await execFileText(pythons.get(pydanticMajor) ?? '', ['-I', '-c', script], {
      cwd: join(root, build),
    });
    return stdout;
  }

  it.each([2, 1] as const)(
    'sends the first satisfiable alternative of each endpoint, under Pydantic v%i',
    async (pydanticMajor) => {
      expect(await run(pydanticMajor, 'auth', perEndpointScript)).toContain('per-endpoint ok');
    },
  );

  it.each([2, 1] as const)(
    'sends every credential and validates the headers without per-endpoint security, under Pydantic v%i',
    async (pydanticMajor) => {
      expect(await run(pydanticMajor, 'auth-legacy', legacyScript)).toContain('legacy ok');
    },
  );

  it.each([2, 1] as const)(
    'requests the token once, refreshes it and retries the token request, under Pydantic v%i',
    async (pydanticMajor) => {
      expect(await run(pydanticMajor, 'auth-oauth', tokenScript)).toContain('tokens ok');
    },
  );

  it.each([2, 1] as const)(
    'replays a call rejected with a token once, under Pydantic v%i',
    async (pydanticMajor) => {
      expect(await run(pydanticMajor, 'auth-oauth', replayScript)).toContain('replay ok');
    },
  );

  it.each([2, 1] as const)(
    'accepts a client given only its OAuth credentials without per-endpoint security, under Pydantic v%i',
    async (pydanticMajor) => {
      expect(await run(pydanticMajor, 'auth-oauth-legacy', legacyOauthScript)).toContain(
        'legacy oauth ok',
      );
    },
  );

  it.each([2, 1] as const)(
    'replays with the remaining retries and the rejected attempt count, keeping the idempotency key, under Pydantic v%i',
    async (pydanticMajor) => {
      expect(await run(pydanticMajor, 'auth-oauth', replayBudgetScript)).toContain(
        'replay budget ok',
      );
    },
  );

  it.each([2, 1] as const)(
    'sends basic credentials encoded, or the keyword and the pair as they are, under Pydantic v%i',
    async (pydanticMajor) => {
      expect(await run(pydanticMajor, 'basic', basicScript('Basic dTpw'))).toContain('basic ok');
      expect(await run(pydanticMajor, 'basic-raw', basicScript('Plain u:p'))).toContain('basic ok');
    },
  );
});
