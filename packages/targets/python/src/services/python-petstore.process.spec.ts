import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IOutputFile } from '@stainlex/writer-kit';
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
  buildPetstoreModel,
  withoutPetstoreMethods,
} from '../test-support/python-petstore.spec-support.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/**
 * What the check runs against the real build: the calls go through a mock transport and what the
 * SDK sent is asserted. An integer path parameter of `0` is a value, not an empty one, and a field
 * renamed on the wire is sent under its wire key (`shipDate`) with an ISO 8601 string.
 */
const checkScript = [
  'import json',
  'import sys',
  'from datetime import datetime, timezone',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from petstore import Petstore',
  'sent = []',
  'def answer(request):',
  '    sent.append(request)',
  '    return httpx.Response(200, json={"name": "doggie", "photoUrls": []})',
  'client = Petstore(api_key="k", http_client=httpx.Client(transport=httpx.MockTransport(answer)))',
  'client.pets.retrieve(0)',
  'client.pets.retrieve(7)',
  'assert [request.url.path for request in sent] == ["/v2/pet/0", "/v2/pet/7"], sent',
  'client.store.place_order(ship_date=datetime(2024, 5, 1, 12, 0, tzinfo=timezone.utc))',
  'client.store.place_order(ship_date="2024-05-01T12:00:00Z")',
  'bodies = [json.loads(request.content) for request in sent[2:]]',
  'assert bodies == [{"shipDate": "2024-05-01T12:00:00+00:00"}, {"shipDate": "2024-05-01T12:00:00Z"}], bodies',
  'try:',
  '    client.users.retrieve("")',
  'except ValueError as error:',
  '    assert "username" in str(error), error',
  'else:',
  '    raise AssertionError("an empty string path parameter must raise")',
  'print("petstore ok")',
].join('\n');

describe('the Petstore SDK, written with Python and run offline (M18 Python lane)', () => {
  let root: string;
  let python: string;
  let files: readonly IOutputFile[] = [];
  const { pythonWriter } = createTestPythonModule();

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const model = withoutPetstoreMethods(await buildPetstoreModel(), ['users.update']);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-petstore-'));
    files = await pythonWriter.write(model, { generatorVersion: '0.0.0-spec' });
    writeFiles(join(root, 'sdk'), files);
    python = await installPython(root, 2);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('generates test_path_params only for the string path parameter, which the method guards', () => {
    const generated = (path: string): string =>
      files.find((file) => file.path === path)?.content ?? expect.unreachable(`no ${path}`);

    expect(generated('tests/api_resources/test_pets.py')).not.toContain('test_path_params');
    expect(generated('tests/api_resources/test_users.py')).toContain('test_path_params_retrieve');
  });

  it('sends /pet/0 for an integer path parameter of 0, shipDate as an ISO 8601 string, and still guards an empty string path parameter, under Pydantic v2', async () => {
    const { stdout } = await execFileText(python, ['-I', '-c', checkScript], {
      cwd: join(root, 'sdk'),
    });

    expect(stdout).toContain('petstore ok');
  });
});
