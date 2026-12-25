import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IOutputFile } from '@stainlex/writer-kit';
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
import { createTestPythonModule } from './python-fixture.spec-support.js';

/**
 * The writer's sub-resource fixture: A's non-standalone shape, nested one level further as A's
 * `beta.messages.batches`, I's standalone shape and I's models-only `ilgs.v1`.
 */
const subresourcesFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/subresources/', import.meta.url),
);

/**
 * The written package's resource and type modules, as I lays them out (`I resources/`, `I types/@12b6674`)
 * and as A nests a sub-resource of a sub-resource (`A resources/beta/messages/`, `types/beta/messages/@40155da`).
 */
const expectedModules = [
  'resources/__init__.py',
  'resources/accounts/__init__.py',
  'resources/accounts/accounts.py',
  'resources/accounts/cards/__init__.py',
  'resources/accounts/cards/cards.py',
  'resources/accounts/cards/limits.py',
  'resources/classifications/__init__.py',
  'resources/classifications/classifications.py',
  'resources/classifications/universal.py',
  'types/__init__.py',
  'types/account.py',
  'types/accounts/__init__.py',
  'types/accounts/card.py',
  'types/accounts/card_create_params.py',
  'types/accounts/cards/__init__.py',
  'types/accounts/cards/limit.py',
  'types/catalog/__init__.py',
  'types/catalog/v1/__init__.py',
  'types/catalog/v1/entry.py',
  'types/classifications/__init__.py',
  'types/classifications/universal/__init__.py',
  'types/classifications/universal/classification.py',
  'types/classifications/universal/universal_create_params.py',
];

/**
 * What the check runs against a real build, through an httpx transport that records every request.
 * Each sub-resource level (`accounts.cards`, the nested `accounts.cards.limits` and the standalone
 * `classifications.universal`) is called six ways: on the sync and on the async client, each
 * directly, through `with_raw_response` and through `with_streaming_response`, the wrapper taken on
 * the top-level resource so every wrapper class's sub-resource property on the way is crossed. Each
 * call must send one request of its method and path and parse its declared model; the standalone
 * sub-resource's response parses the models-only package's model it imports, and each nested
 * `types/` package re-exports its own modules.
 */
const checkScript = [
  'import sys, json, asyncio',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from acme import Acme, AsyncAcme',
  'from acme.resources.accounts import AccountsResource',
  'from acme.resources.accounts.cards import CardsResource, AsyncCardsResource',
  'from acme.resources.accounts.cards.limits import LimitsResource, AsyncLimitsResource',
  'from acme.types.accounts import Card, CardCreateParams',
  'from acme.types.accounts.cards import Limit',
  'from acme.types.classifications.universal import Classification, UniversalCreateParams',
  'from acme.types.catalog.v1 import Entry',
  'import acme.resources.accounts as accounts_package',
  'import acme.resources.accounts.cards as cards_package',
  'import acme.resources.classifications as classifications_package',
  'def list_classes(name):',
  '    return [f"{prefix}{name}Resource{suffix}" for prefix, suffix in [("", ""), ("Async", ""), ("", "WithRawResponse"),',
  '            ("Async", "WithRawResponse"), ("", "WithStreamingResponse"), ("Async", "WithStreamingResponse")]]',
  'assert accounts_package.__all__ == list_classes("Cards") + list_classes("Accounts"), accounts_package.__all__',
  'assert cards_package.__all__ == list_classes("Limits") + list_classes("Cards"), cards_package.__all__',
  'assert accounts_package.CardsResource is CardsResource',
  'assert classifications_package.__all__ == list_classes("Classifications"), classifications_package.__all__',
  'sent = []',
  'def answer(request):',
  '    sent.append(request)',
  '    if request.url.path == "/classifications/universal":',
  '        return httpx.Response(200, json={"score": 0.5, "entry": {"label": "l"}})',
  '    if request.url.path.endswith("/limits"):',
  '        return httpx.Response(200, json={"amount": 7})',
  '    return httpx.Response(200, json={"id": "c1", "name": "n"})',
  'levels = [',
  '    (["accounts", "cards"], "create", {"account_id": "a1", "name": "n"}, ("POST", "/accounts/a1/cards"),',
  '     lambda parsed: isinstance(parsed, Card) and parsed.id == "c1"),',
  '    (["accounts", "cards", "limits"], "retrieve", {"card_id": "c1"}, ("GET", "/cards/c1/limits"),',
  '     lambda parsed: isinstance(parsed, Limit) and parsed.amount == 7),',
  '    (["classifications", "universal"], "create", {"text": "t"}, ("POST", "/classifications/universal"),',
  '     lambda parsed: isinstance(parsed, Classification) and isinstance(parsed.entry, Entry)),',
  ']',
  'def reach(client, path, wrapper):',
  '    target = getattr(client, path[0])',
  '    if wrapper is not None:',
  '        target = getattr(target, wrapper)',
  '    for name in path[1:]:',
  '        target = getattr(target, name)',
  '    return target',
  'def require_sent(request, count):',
  '    assert len(sent) == count and (sent[-1].method, sent[-1].url.path) == request, (count, sent)',
  'def call_sync(client):',
  '    for path, method, arguments, request, is_expected in levels:',
  '        count = len(sent)',
  '        assert is_expected(getattr(reach(client, path, None), method)(**arguments)), path',
  '        require_sent(request, count + 1)',
  '        raw = getattr(reach(client, path, "with_raw_response"), method)(**arguments)',
  '        assert is_expected(raw.parse()), path',
  '        require_sent(request, count + 2)',
  '        with getattr(reach(client, path, "with_streaming_response"), method)(**arguments) as streamed:',
  '            assert is_expected(streamed.parse()), path',
  '        require_sent(request, count + 3)',
  'async def call_async(client):',
  '    for path, method, arguments, request, is_expected in levels:',
  '        count = len(sent)',
  '        assert is_expected(await getattr(reach(client, path, None), method)(**arguments)), path',
  '        require_sent(request, count + 1)',
  '        raw = await getattr(reach(client, path, "with_raw_response"), method)(**arguments)',
  '        assert is_expected(await raw.parse()), path',
  '        require_sent(request, count + 2)',
  '        async with getattr(reach(client, path, "with_streaming_response"), method)(**arguments) as streamed:',
  '            assert is_expected(await streamed.parse()), path',
  '        require_sent(request, count + 3)',
  'client = Acme(api_key="k", http_client=httpx.Client(transport=httpx.MockTransport(answer)))',
  'async_client = AsyncAcme(api_key="k", http_client=httpx.AsyncClient(transport=httpx.MockTransport(answer)))',
  'assert isinstance(client.accounts, AccountsResource)',
  'assert isinstance(client.accounts.cards, CardsResource)',
  'assert isinstance(client.accounts.cards.limits, LimitsResource)',
  'assert isinstance(async_client.accounts.cards, AsyncCardsResource)',
  'assert isinstance(async_client.accounts.cards.limits, AsyncLimitsResource)',
  'call_sync(client)',
  'assert json.loads(sent[0].content) == {"name": "n"}, sent[0].content',
  'asyncio.run(call_async(async_client))',
  'assert len(sent) == 18, len(sent)',
  'assert client.accounts.retrieve("a1").id == "c1"',
  'assert sent[-1].url.path == "/accounts/a1", sent[-1]',
  'print("subresources ok")',
].join('\n');

describe('sub-resources and the models they declare, written and run offline (M5a task 475)', () => {
  let root: string;
  let files: readonly IOutputFile[];
  let python: string;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const model = await buildFixtureModel(subresourcesFixtureDirectory, ['python']);
    files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-subresources-'));
    writeFiles(join(root, 'sdk'), files);
    python = await installPython(root, 2);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes a package per resource with sub-resources and per sub-resource types package, and none for the models-only resource', () => {
    const modules = files
      .map(({ path }) => path)
      .filter((path) => /^src\/acme\/(resources|types)\//.test(path))
      .map((path) => path.slice('src/acme/'.length))
      .sort();
    const testFiles = files.map(({ path }) => path).filter((path) => path.startsWith('tests/api_'));

    expect(modules).toEqual(expectedModules);
    expect(testFiles.sort()).toEqual([
      'tests/api_resources/__init__.py',
      'tests/api_resources/accounts/__init__.py',
      'tests/api_resources/accounts/cards/__init__.py',
      'tests/api_resources/accounts/cards/test_limits.py',
      'tests/api_resources/accounts/test_cards.py',
      'tests/api_resources/classifications/__init__.py',
      'tests/api_resources/classifications/test_universal.py',
      'tests/api_resources/test_accounts.py',
    ]);
  });

  it("re-exports a sub-resource's classes from its parent's package unless it is standalone (A resources/messages/__init__.py@40155da, I resources/classifications/__init__.py@12b6674)", () => {
    const read = (path: string): string =>
      files.find((file) => file.path === `src/acme/${path}`)?.content ?? '';

    expect(read('resources/accounts/__init__.py')).toContain('from .cards import (');
    expect(read('resources/accounts/cards/__init__.py')).toContain('from .limits import (');
    expect(read('resources/classifications/__init__.py')).not.toContain('Universal');
  });

  it('reaches each sub-resource from its parent and its sub-resource modules from their package, as I does', () => {
    const read = (path: string): string =>
      files.find((file) => file.path === `src/acme/${path}`)?.content ?? '';

    expect(read('resources/__init__.py')).toContain('from .classifications import (');
    expect(read('resources/classifications/__init__.py')).toContain(
      'from .classifications import (',
    );
    expect(read('resources/classifications/classifications.py')).toContain(
      '    @cached_property\n    def universal(self) -> UniversalResource:\n        return UniversalResource(self._client)\n',
    );
    expect(read('resources/classifications/classifications.py')).toContain(
      'return UniversalResourceWithRawResponse(self._classifications.universal)',
    );
    expect(read('resources/classifications/universal.py')).toContain(
      'from ...types.classifications.universal import universal_create_params\n',
    );
    expect(read('types/classifications/__init__.py')).toMatch(
      /\n\nfrom __future__ import annotations\n$/,
    );
    expect(read('types/classifications/universal/__init__.py')).toContain(
      'from .universal_create_params import UniversalCreateParams as UniversalCreateParams',
    );
    expect(read('types/__init__.py')).not.toContain('Classification');
    expect(read('_client.py')).toContain(
      'from .resources.classifications.classifications import ClassificationsResource, AsyncClassificationsResource',
    );
    expect(read('_client.py')).not.toContain('catalog');
  });

  it('calls every sub-resource level, nested ones included, sync and async, each directly, raw and streaming, under Pydantic v2', async () => {
    const { stdout } = await execFileText(python, ['-I', '-c', checkScript], {
      cwd: join(root, 'sdk'),
    });

    expect(stdout).toContain('subresources ok');
  });
});
