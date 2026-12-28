import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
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
 * The writer's hyphenated resource fixture: `card-accounts`, its standalone `card-details` and that
 * one's `spend-limits`, each declaring a model.
 */
const hyphenatedFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/hyphenated-subresources/', import.meta.url),
);

/**
 * The written resource, type and test modules: every hyphenated segment cased as O cases
 * `trip-details` (`O resources/trip_details.py`, `tests/api_resources/test_trip_details.py@b90fe1f`).
 */
const expectedModules = [
  'src/acme/resources/__init__.py',
  'src/acme/resources/card_accounts/__init__.py',
  'src/acme/resources/card_accounts/card_accounts.py',
  'src/acme/resources/card_accounts/card_details/__init__.py',
  'src/acme/resources/card_accounts/card_details/card_details.py',
  'src/acme/resources/card_accounts/card_details/spend_limits.py',
  'src/acme/types/__init__.py',
  'src/acme/types/account.py',
  'src/acme/types/card_accounts/__init__.py',
  'src/acme/types/card_accounts/card_details/__init__.py',
  'src/acme/types/card_accounts/card_details/card.py',
  'src/acme/types/card_accounts/card_details/card_detail_create_params.py',
  'src/acme/types/card_accounts/card_details/limit.py',
  'tests/api_resources/__init__.py',
  'tests/api_resources/card_accounts/__init__.py',
  'tests/api_resources/card_accounts/card_details/__init__.py',
  'tests/api_resources/card_accounts/card_details/test_spend_limits.py',
  'tests/api_resources/card_accounts/test_card_details.py',
  'tests/api_resources/test_card_accounts.py',
];

/**
 * What the check runs against a real build: each level is reached by its Python name on the sync
 * client and through the raw wrapper, sends its request and parses its model; the standalone
 * `card_details` is not re-exported from its parent's package, the non-standalone `spend_limits` is
 * from its own.
 */
const checkScript = [
  'import sys',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from acme import Acme',
  'from acme.types import Account',
  'from acme.types.card_accounts.card_details import Card, Limit',
  'import acme.resources.card_accounts as card_accounts_package',
  'import acme.resources.card_accounts.card_details as card_details_package',
  'assert "CardDetailsResource" not in card_accounts_package.__all__, card_accounts_package.__all__',
  'assert card_details_package.__all__[0] == "SpendLimitsResource", card_details_package.__all__',
  'sent = []',
  'def answer(request):',
  '    sent.append(request)',
  '    if request.url.path.endswith("/limits"):',
  '        return httpx.Response(200, json={"amount": 7})',
  '    return httpx.Response(200, json={"id": "c1", "name": "n"})',
  'client = Acme(api_key="k", http_client=httpx.Client(transport=httpx.MockTransport(answer)))',
  'assert isinstance(client.card_accounts.retrieve("a1"), Account)',
  'assert isinstance(client.card_accounts.card_details.create("a1", name="n"), Card)',
  'assert isinstance(client.card_accounts.card_details.spend_limits.retrieve("c1"), Limit)',
  'raw = client.card_accounts.with_raw_response.card_details.spend_limits.retrieve("c1")',
  'assert raw.parse().amount == 7',
  'assert [request.url.path for request in sent] == ["/accounts/a1", "/accounts/a1/cards", "/cards/c1/limits", "/cards/c1/limits"], sent',
  'print("hyphenated ok")',
].join('\n');

describe('hyphenated resources and sub-resources, written with Python names and run offline (task 476 fix round)', () => {
  let root: string;
  let files: readonly IOutputFile[];
  let python: string;
  let model: ISdkModel;
  const { pythonWriter } = createTestPythonModule();

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    model = await buildFixtureModel(hyphenatedFixtureDirectory, ['python']);
    files = await pythonWriter.write(model, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-hyphenated-'));
    writeFiles(join(root, 'sdk'), files);
    python = await installPython(root, 2);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('cases every hyphenated segment of a module, types package and test path, and writes none raw', () => {
    const modules = files
      .map(({ path }) => path)
      .filter((path) => /^(src\/acme\/(resources|types)|tests\/api_resources)\//.test(path))
      .sort();

    expect(modules).toEqual(expectedModules);
    expect(files.map(({ path }) => path).filter((path) => /^(src|tests)\/.*-/.test(path))).toEqual(
      [],
    );
  });

  it("lists a hyphenated resource's models for api.md by its config names, imported from its cased types package (475 review B-3)", () => {
    const { languageProfile } = pythonWriter;
    const fences = languageProfile.listWrittenResources(model).map((location) => {
      const typeNames = languageProfile
        .listWrittenModels(location.names, model)
        .map(({ name }) => name);
      return [
        location.names.join('.'),
        ...languageProfile.renderApiMdTypes(location.filePath, typeNames, model),
      ];
    });

    expect(fences).toEqual([
      ['card-accounts', '```python', 'from acme.types import Account', '```'],
      [
        'card-accounts.card-details',
        '```python',
        'from acme.types.card_accounts.card_details import Card',
        '```',
      ],
      [
        'card-accounts.card-details.spend-limits',
        '```python',
        'from acme.types.card_accounts.card_details import Limit',
        '```',
      ],
    ]);
  });

  it('reaches each level by its Python name, sync and raw, under Pydantic v2', async () => {
    const { stdout } = await execFileText(python, ['-I', '-c', checkScript], {
      cwd: join(root, 'sdk'),
    });

    expect(stdout).toContain('hyphenated ok');
  });
});
