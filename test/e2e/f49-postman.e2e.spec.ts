import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  FakePostmanApi,
  rateLimitedFailure,
} from '../../packages/postman/src/services/fake-postman-api.spec-support.js';
import { requireSeeded } from '../../packages/postman/src/services/postman-converter.spec-support.js';
import {
  copyFixture,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runCli,
  testTimeoutMs,
} from './e2e-support.js';

/**
 * F49 end to end (task 1413): the built CLI generates the petstore's Postman collection with the seeded converter,
 * then pushes it to a fake Postman API on a loopback port: `push --create --workspace`, a second and third push that
 * find nothing to change, one 429 waited out, and a 401.
 *
 * Nothing leaves the machine: the converter is the seeded one (`pnpm seed:postman`) and the API is `FakePostmanApi`.
 */

const apiKey = 'e2e-postman-key';
const workspaceId = 'e2e-workspace';
const fixtureDirectory = join(repositoryRoot, 'test/fixtures/openapi/petstore-swagger2');
const scratchRoot = resolveSuiteScratchRoot('f49-postman');
const projectDirectory = join(scratchRoot, 'petstore');
const collectionDirectory = 'postman';
const api = new FakePostmanApi(apiKey);
let apiUrl: string;
let converterEnvironment: Record<string, string>;
let collectionUid: string;

/**
 * Runs `stainlex postman push --format json` in the petstore project against the fake.
 *
 * @param args - the flags after `push`.
 * @param key - the API key the CLI reads from `POSTMAN_API_KEY`.
 * @returns how the CLI ended.
 */
function runPush(args: readonly string[], key: string = apiKey): ReturnType<typeof runCli> {
  return runCli(
    projectDirectory,
    [
      '--format',
      'json',
      'postman',
      'push',
      '--out',
      collectionDirectory,
      '--api-url',
      apiUrl,
      ...args,
    ],
    undefined,
    { POSTMAN_API_KEY: key },
  );
}

/**
 * Asserts the API key is in nothing a run printed.
 *
 * @param run - how a CLI run ended.
 */
function expectNoApiKey(run: Awaited<ReturnType<typeof runCli>>): void {
  expect(`${run.stdout}${run.stderr}`).not.toContain(apiKey);
}

describe('stainlex postman generate and push, against a fake Postman API (F49, task 1413)', () => {
  beforeAll(async () => {
    converterEnvironment = { STAINLEX_POSTMAN_CONVERTER_DIR: requireSeeded() };
    apiUrl = await api.start();
    copyFixture(fixtureDirectory, projectDirectory);
    mkdirSync(join(projectDirectory, '.stainless'), { recursive: true });
    writeFileSync(
      join(projectDirectory, '.stainless/workspace.json'),
      '{"openapi_spec":"../openapi3.yaml","stainless_config":"../stainless.yml","targets":{"typescript":{"output_path":"../out/typescript"}}}\n',
    );
    const generated = await runCli(
      projectDirectory,
      ['postman', 'generate', '--out', collectionDirectory],
      undefined,
      converterEnvironment,
    );
    expect(generated.exitCode).toBe(0);
  }, testTimeoutMs);

  afterAll(async () => {
    await api.stop();
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it(
    'creates, pushes, then finds nothing to change',
    async () => {
      expect(
        readdirSync(join(projectDirectory, collectionDirectory)).filter((name) =>
          name.endsWith('.postman_collection.json'),
        ),
      ).toHaveLength(1);

      const created = await runPush(['--create', '--workspace', workspaceId]);
      expect(created.exitCode).toBe(0);
      expectNoApiKey(created);
      const [createdUid] = api.listCollectionUids(workspaceId);
      expect(createdUid).toBeDefined();
      collectionUid = createdUid ?? '';
      expect(JSON.parse(created.stdout)).toMatchObject({ created: { uid: createdUid } });
      expect(api.requests.at(-1)).toEqual({
        method: 'POST',
        path: '/collections',
        workspace: workspaceId,
      });

      for (const attempt of [1, 2]) {
        const pushed = await runPush(['--collection', collectionUid]);
        expect(pushed.exitCode, `push ${attempt}`).toBe(0);
        expectNoApiKey(pushed);
        expect(JSON.parse(pushed.stdout)).toMatchObject({ added: [], changed: [], removed: [] });
      }
      expect(api.requests.map(({ method }) => method)).toEqual(['POST', 'GET', 'GET']);
      for (const fileName of readdirSync(join(projectDirectory, collectionDirectory))) {
        expect(
          readFileSync(join(projectDirectory, collectionDirectory, fileName), 'utf8'),
          fileName,
        ).not.toContain(apiKey);
      }
    },
    testTimeoutMs,
  );

  it(
    'waits out one 429',
    async () => {
      const requestsBefore = api.requests.length;
      api.scriptFailures('GET', rateLimitedFailure(1));
      const pushed = await runPush(['--collection', collectionUid]);
      expect(pushed.exitCode).toBe(0);
      expectNoApiKey(pushed);
      expect(api.requests.slice(requestsBefore).map(({ method }) => method)).toEqual([
        'GET',
        'GET',
      ]);
    },
    testTimeoutMs,
  );

  it(
    'exits 1 on a 401 with Postman/AccessDenied',
    async () => {
      const denied = await runPush(['--collection', collectionUid], 'a-wrong-key');
      expect(denied.exitCode).toBe(1);
      // The CLI prints a DomainException as `error: <message>`, never its code, for every command.
      expect(denied.stderr).toContain(
        `error: Postman refused GET /collections/${collectionUid} with status 401`,
      );
      expect(denied.stderr).toContain('the API key is wrong or revoked');
      expect(`${denied.stdout}${denied.stderr}`).not.toContain('a-wrong-key');
      expectNoApiKey(denied);
    },
    testTimeoutMs,
  );
});
