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
import { buildPetstoreV3Model } from '../test-support/python-petstore.spec-support.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/**
 * What the check runs against the real build, through a mock transport: `pets.delete` sends its
 * header parameter `api_key` when given and leaves it out when not (task 1432, UNCONFIRMED, U-51);
 * `pets.upload_image` sends its bytes as the body with the spec's media type and
 * `additionalMetadata` in the query (task 1433, UNCONFIRMED, U-52), on the sync and async clients;
 * `users.create_with_list` sends its array body as the JSON list itself (task 1435, UNCONFIRMED, U-53).
 */
const checkScript = [
  'import sys',
  'import asyncio',
  'import json',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from petstore import Petstore, AsyncPetstore',
  'sent = []',
  'def answer(request):',
  '    sent.append(request)',
  '    return httpx.Response(200, json={"code": 200, "type": "t", "message": "m"})',
  'client = Petstore(petstore_auth_value="t", http_client=httpx.Client(transport=httpx.MockTransport(answer)))',
  'client.pets.delete(1, api_key="k1")',
  'client.pets.delete(2)',
  'assert sent[0].headers.get("api_key") == "k1", sent[0].headers',
  'assert "api_key" not in sent[1].headers, sent[1].headers',
  'client.pets.upload_image(3, b"\\x00\\x01\\x02", additional_metadata="m1")',
  'client.users.create_with_list(users=[{"username": "u1"}, {"username": "u2"}])',
  'async def upload():',
  '    async def answer_async(request):',
  '        return answer(request)',
  '    transport = httpx.MockTransport(answer_async)',
  '    async with AsyncPetstore(petstore_auth_value="t", http_client=httpx.AsyncClient(transport=transport)) as async_client:',
  '        await async_client.pets.upload_image(4, b"\\x03", additional_metadata="m2")',
  '        await async_client.pets.delete(5, api_key="k5")',
  '        await async_client.pets.delete(6)',
  'asyncio.run(upload())',
  'for request, path, query, content in [(sent[2], "/api/v3/pet/3/uploadImage", "additionalMetadata=m1", b"\\x00\\x01\\x02"), (sent[4], "/api/v3/pet/4/uploadImage", "additionalMetadata=m2", b"\\x03")]:',
  '    assert request.method == "POST" and request.url.path == path, request.url',
  '    assert request.url.query.decode() == query, request.url',
  '    assert request.headers["content-type"] == "application/octet-stream", request.headers',
  '    assert request.content == content, request.content',
  'assert sent[5].headers.get("api_key") == "k5", sent[5].headers',
  'assert "api_key" not in sent[6].headers, sent[6].headers',
  'listed = sent[3]',
  'assert listed.method == "POST" and listed.url.path == "/api/v3/user/createWithList", listed.url',
  'assert json.loads(listed.content) == [{"username": "u1"}, {"username": "u2"}], listed.content',
  'print("petstore v3 ok")',
].join('\n');

describe('the Petstore v3 SDK, written with Python and run offline (M18 tasks 1432, 1433 and 1435)', () => {
  let root: string;
  let python: string;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const model = await buildPetstoreV3Model();
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-petstore-v3-'));
    const { pythonWriter } = createTestPythonModule();
    writeFiles(
      join(root, 'sdk'),
      await pythonWriter.write(model, {
        generatorVersion: '0.0.0-spec',
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    );
    python = await installPython(root, 2);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('sends the header parameter only when given, the raw bytes beside the query parameter and the array body as the list itself, under Pydantic v2', async () => {
    const { stdout } = await execFileText(python, ['-I', '-c', checkScript], {
      cwd: join(root, 'sdk'),
    });

    expect(stdout).toContain('petstore v3 ok');
  });
});
