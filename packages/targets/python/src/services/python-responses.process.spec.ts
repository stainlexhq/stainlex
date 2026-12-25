import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type ISdkModel,
  PrimitiveKind,
  ResponseKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import {
  installPython,
  installTimeoutMs,
  repositoryRoot,
  writeFiles,
} from '../../test/python-process.js';
import { createTestPythonModule, withPythonPackage } from './python-fixture.spec-support.js';

/** A schema-less value, what the SDK model reads `{}` as. */
const unknownType = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.unknown,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
} as const;

/**
 * The `auth` fixture with `records.list` returning `{}` and `records.search` a map of anything, the
 * two other shapes task 436 writes.
 */
function withSchemalessAndMapResponses(model: ISdkModel): ISdkModel {
  return {
    ...model,
    resources: model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map((method) => {
        if (method.name === 'list') {
          return { ...method, responseType: unknownType };
        }
        return method.name === 'search'
          ? {
              ...method,
              responseType: {
                kind: TypeReferenceKind.object,
                properties: [],
                additionalProperties: unknownType,
                isClosed: false,
                composedModels: [],
                unmergedTypes: [],
                objectConstraints: null,
                isNullable: false,
                description: null,
                isEmptyObject: false,
                nestedName: null,
                hasArraySuffix: false,
                namingOverrides: [],
              },
            }
          : method;
      }),
    })),
  };
}

/**
 * The `auth` fixture with `records.list` returning a plain string and `records.search` a `204` with
 * no content, the scalar and void shapes of task 436's fix round.
 */
function withStringAndNoContentResponses(model: ISdkModel): ISdkModel {
  return {
    ...model,
    resources: model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map((method) => {
        if (method.name === 'list') {
          return { ...method, responseType: { ...unknownType, primitive: PrimitiveKind.string } };
        }
        return method.name === 'search'
          ? {
              ...method,
              responseType: null,
              responseTypeName: null,
              responseMediaType: null,
              responseKind: ResponseKind.none,
            }
          : method;
      }),
    })),
  };
}

/**
 * The head of each script: a client whose transport records each request and answers it with
 * `body` as JSON, or with no content while `body` is `None`.
 */
const scriptHead = [
  'import sys, asyncio',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from acme import Conformance, AsyncConformance',
  'seen = []',
  'def handler(request):',
  '    seen.append(request)',
  '    return httpx.Response(204) if body is None else httpx.Response(200, json=body)',
  'client = Conformance(query_key="q", http_client=httpx.Client(transport=httpx.MockTransport(handler)))',
  'async_client = AsyncConformance(query_key="q", http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)))',
];

/** The fixture as it is: both list responses read as a list of `Record`, sync and async. */
const listScript = [
  ...scriptHead,
  'from acme.types import Record, RecordListResponse, RecordSearchResponse',
  'body = [{"id": "r1"}, {"id": "r2"}]',
  'records = client.records.list()',
  'assert [record.id for record in records] == ["r1", "r2"], records',
  'assert all(isinstance(record, Record) for record in records), records',
  'found = asyncio.run(async_client.records.search())',
  'assert isinstance(found, list) and isinstance(found[0], Record), found',
  'assert RecordListResponse == RecordSearchResponse',
].join('\n');

/** The schema-less response read as the JSON it is, the map as a dict. */
const schemalessScript = [
  ...scriptHead,
  'body = {"anything": [1, "two"]}',
  'assert client.records.list() == {"anything": [1, "two"]}',
  'assert asyncio.run(async_client.records.search()) == {"anything": [1, "two"]}',
].join('\n');

/**
 * The string response read as `str`, which the runtime reads as the body's text as it is, so a JSON
 * string keeps its quotes (`_response.py:54`, the pinned runtime's `(str, lambda response:
 * response.text)`); the one with no content as `None`, accepting any media type.
 */
const scalarScript = [
  ...scriptHead,
  'body = "plain"',
  `assert client.records.list() == '"plain"', client.records.list()`,
  `assert asyncio.run(async_client.records.list()) == '"plain"'`,
  'body = None',
  'assert client.records.search() is None',
  'assert seen[-1].headers["accept"] == "*/*", seen[-1].headers',
  'assert asyncio.run(async_client.records.search()) is None',
  'assert seen[-1].headers["accept"] == "*/*", seen[-1].headers',
].join('\n');

describe('the responses that are not declared models, run offline under both Pydantic majors (M5a task 436)', () => {
  let root: string;
  let pythons: Map<1 | 2, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-responses-'));
    const auth = withPythonPackage(await buildConformanceFixtureModel('auth'), 'acme');
    const { pythonWriter } = createTestPythonModule();
    const context = {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    };
    writeFiles(join(root, 'lists'), await pythonWriter.write(auth, context));
    writeFiles(
      join(root, 'schemaless'),
      await pythonWriter.write(withSchemalessAndMapResponses(auth), context),
    );
    writeFiles(
      join(root, 'scalars'),
      await pythonWriter.write(withStringAndNoContentResponses(auth), context),
    );
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Runs a script in a build's folder and says what it wrote to stderr. */
  function run(pydanticMajor: 1 | 2, build: string, script: string): string {
    const result = spawnSync(pythons.get(pydanticMajor) ?? '', ['-I', '-c', script], {
      cwd: join(root, build),
      encoding: 'utf8',
    });
    return `${result.status ?? 'killed'} ${result.stderr}`;
  }

  it.each([2, 1] as const)(
    'reads a list response as its alias of models, under Pydantic v%i',
    (pydanticMajor) => {
      expect(run(pydanticMajor, 'lists', listScript)).toBe('0 ');
    },
  );

  it.each([2, 1] as const)(
    'reads a schema-less response as object and a map as its Dict alias, under Pydantic v%i',
    (pydanticMajor) => {
      expect(run(pydanticMajor, 'schemaless', schemalessScript)).toBe('0 ');
    },
  );

  it.each([2, 1] as const)(
    'reads a string response as str and one with no content as None, under Pydantic v%i',
    (pydanticMajor) => {
      expect(run(pydanticMajor, 'scalars', scalarScript)).toBe('0 ');
    },
  );
});
