import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  execFileText,
  installPython,
  installTimeoutMs,
  repositoryRoot,
} from '../../test/python-process.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/** The writer's resource fixture: the skeleton fixture plus a JSON-body and a query method. */
const resourcesFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/resources/', import.meta.url),
);

/**
 * What the check runs against a real build of the resource fixture, through an httpx transport
 * that records every request:
 * - an empty path argument raises O's `ValueError` before any request is sent;
 * - a call sends the `path_template` path with the argument escaped;
 * - `create` sends its params module's JSON body, an omitted optional argument left out;
 * - `lookup` sends its query through `make_request_options(query=...)`;
 * - the async twin and its params modules import.
 */
const checkScript = [
  'import sys, json',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from acme import Acme',
  'from acme.resources import CardsResource, AsyncCardsResource',
  'from acme.types import card_create_params, card_lookup_params',
  'sent = []',
  'def answer(request):',
  '    sent.append(request)',
  '    return httpx.Response(200, json={"id": "c/1"})',
  'client = Acme(api_key="k", http_client=httpx.Client(transport=httpx.MockTransport(answer)))',
  'assert isinstance(client.cards, CardsResource)',
  'try:',
  '    client.cards.retrieve("")',
  'except ValueError as error:',
  '    assert str(error) == "Expected a non-empty value for `card_id` but received \'\'", error',
  'else:',
  '    raise AssertionError("an empty card_id was sent")',
  'assert sent == [], sent',
  'card = client.cards.retrieve("c/1")',
  'assert card.id == "c/1", card',
  'assert sent[-1].url.raw_path == b"/cards/c%2F1", sent',
  'client.cards.create(name="n")',
  'assert (sent[-1].method, sent[-1].url.path) == ("POST", "/cards"), sent[-1]',
  'assert json.loads(sent[-1].content) == {"name": "n"}, sent[-1].content',
  'client.cards.lookup(name="n", limit=2)',
  'assert (sent[-1].method, dict(sent[-1].url.params)) == ("GET", {"name": "n", "limit": "2"}), sent[-1].url',
  'assert AsyncCardsResource.__name__ == "AsyncCardsResource"',
  'print("resources ok")',
].join('\n');

describe('the written resource module, run offline under both Pydantic majors (M5a task 410)', () => {
  let root: string;
  let pythons: Map<1 | 2, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const model = await buildFixtureModel(resourcesFixtureDirectory, ['python']);
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-resources-'));
    for (const file of files) {
      const path = join(root, 'sdk', file.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, file.content);
    }
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([2, 1] as const)(
    'raises ValueError for an empty path argument before any request, and sends a path, a JSON body and a query, under Pydantic v%i',
    async (pydanticMajor) => {
      const { stdout: output } = await execFileText(
        pythons.get(pydanticMajor) ?? '',
        ['-I', '-c', checkScript],
        { cwd: join(root, 'sdk') },
      );

      expect(output).toContain('resources ok');
    },
  );
});
