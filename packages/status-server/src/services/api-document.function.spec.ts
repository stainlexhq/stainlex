import { readFile } from 'node:fs/promises';

import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { apiBodySchemas } from '../constants/api-body-schemas.constant.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { JsonValue } from '../interfaces/i-json-value.js';
import type { IOpenApiSchema } from '../interfaces/i-open-api-document.js';
import { adminOrigin } from '../test-support/admin-access.spec-support.js';
import {
  ApiDocumentCalls,
  listExampleCalls,
} from '../test-support/api-document-calls.spec-support.js';
import { buildApiDocument } from './api-document.function.js';
import { listReferenceCalls } from './api-reference.function.js';

const document = buildApiDocument();
const calls = listReferenceCalls(document);
const examples = listExampleCalls(document);

/** The named shapes, with every key refused that a shape does not list, so that a new field without a word on it fails. */
const strictComponents = JSON.parse(
  JSON.stringify(document.components.schemas).replaceAll(
    '"properties":',
    '"additionalProperties":false,"properties":',
  ),
) as Record<string, IOpenApiSchema>;

const ajv = new Ajv2020({
  strict: false,
  allErrors: true,
  formats: {
    'date-time': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/,
    date: /^\d{4}-\d{2}-\d{2}$/,
  },
});

function compile(schema: IOpenApiSchema): ValidateFunction {
  return ajv.compile({ ...schema, components: { schemas: strictComponents } });
}

/** @returns the schema of an answer, whether it stands at the call or is shared. */
function findAnswerSchema(call: (typeof calls)[number], status: number): IOpenApiSchema | null {
  const answer = call.operation.responses[String(status)];
  if (answer === undefined) {
    throw new Error(`${call.operation.operationId} says nothing about ${String(status)}`);
  }
  const shared = '$ref' in answer ? answer.$ref.split('/').at(-1) : undefined;
  const { content } =
    shared === undefined || !('$ref' in answer)
      ? (answer as Exclude<typeof answer, { $ref: string }>)
      : (document.components.responses[shared] ?? {});
  return content?.['application/json']?.schema ?? null;
}

/** Compares an answer with what is written about it. */
function assertDescribed(schema: IOpenApiSchema | null, body: JsonValue, name: string): void {
  if (schema === null) {
    expect(body, name).toBeNull();
    return;
  }
  const validate = compile(schema);
  expect(validate(body) ? [] : validate.errors, name).toEqual([]);
}

/** @returns the names in the object that a body wraps its fields in, and those beside it. */
function listFields(schema: IOpenApiSchema): string[] {
  return Object.entries(schema.properties ?? {}).flatMap(([name, part]) =>
    part.properties === undefined ? [name] : Object.keys(part.properties),
  );
}

/** @returns the names that a file reads out of a body: every reader is given the name as a text, or takes it by itself. */
async function findReadFields(files: readonly string[]): Promise<string[]> {
  const sources = await Promise.all(
    files.map((file) => readFile(new URL(file, import.meta.url), 'utf8')),
  );
  const patterns = [
    /readApi(?:Text|Switch|Choice|Ids|Moment|Number)\(\s*\w+,\s*'(\w+)'/g,
    /\bpart\.(\w+)/g,
    /\[('\w+'(?:, '\w+')*)\]\.some\(\(name\) => \(part\[name\]/g,
    /\{ (metadata) \}: IJsonObject/g,
  ];
  const names = sources.flatMap((source) =>
    patterns.flatMap((pattern) =>
      [...source.matchAll(pattern)].flatMap(([, found = '']) => found.match(/\w+/g) ?? []),
    ),
  );
  return [...new Set(names)].sort();
}

function mergeFields(...schemas: readonly IOpenApiSchema[]): string[] {
  return [...new Set(schemas.flatMap(listFields))].sort();
}

let world: ApiDocumentCalls;
beforeAll(async () => {
  world = await ApiDocumentCalls.open();
});
afterAll(async () => {
  await world.close();
});

describe('the OpenAPI document of the API (F50, task 1783)', () => {
  it('has every call of the route table, with its scope, and no other', () => {
    const { routes } = world.api.handler;
    const real = routes
      .filter(({ role }) => role === 'apiKey')
      .map(({ method, path, scope }) => `${method} ${path.replace(/<\w+>/g, '{}')} ${scope}`);
    const written = calls.map(
      ({ method, path, operation }) =>
        `${method} ${path.replace(/\{\w+\}/g, '{}')} ${operation['x-key-scope']}`,
    );
    expect(written.sort()).toEqual(real.sort());
    expect(new Set(calls.map(({ operation }) => operation.operationId)).size).toBe(calls.length);
  });

  it('describes every field a call reads, and no other', async () => {
    const { newComponent, componentChange, newGroup, groupChange } = apiBodySchemas;
    const { newEvent, eventChange, updateChange, downtimeEnd, downtimeCancelling } = apiBodySchemas;
    const { newLinkedPage, linkedPageChange, linkedPageLookUp } = apiBodySchemas;
    const read = {
      component: await findReadFields(['api-component.service.ts']),
      group: await findReadFields(['api-component-group.service.ts']),
      event: await findReadFields([
        ...['api-event-body.function.ts', 'api-metadata.function.ts', 'api-moment.function.ts'],
      ]),
      linkedPage: await findReadFields(['api-linked-page.service.ts']),
      update: await findReadFields(['api-incident-update.service.ts']),
      subscriber: await findReadFields(['api-subscriber.service.ts']),
    };
    expect(read.component).toEqual(mergeFields(newComponent, componentChange));
    const { newSubscriber, subscriberChange } = apiBodySchemas;
    expect(read.subscriber).toEqual(mergeFields(newSubscriber, subscriberChange));
    expect(read.group).toEqual(mergeFields(newGroup, groupChange));
    expect(read.linkedPage).toEqual(mergeFields(newLinkedPage, linkedPageChange, linkedPageLookUp));
    expect(read.event).toEqual(mergeFields(newEvent, eventChange));
    // Cancelling and extending read their text as every update does.
    expect(read.update).toEqual(mergeFields(updateChange, downtimeEnd, downtimeCancelling));
  });

  it('describes every parameter of the lists, and no other', async () => {
    const files = [
      ...['api-list.service.ts', 'api-incident.service.ts', 'api-preview.service.ts'],
      'api-subscriber.service.ts',
    ];
    const sources = await Promise.all(
      files.map((file) => readFile(new URL(file, import.meta.url), 'utf8')),
    );
    const read = [
      ...sources
        .join('')
        .matchAll(/query\.get\('(\w+)'\)|(?:readNumber|readChoice)\(query, '(\w+)'/g),
    ].map(([, text, number]) => text ?? number);
    const written = calls
      .flatMap(({ operation }) => operation.parameters)
      .filter((parameter) => parameter.in === 'query')
      .map(({ name }) => name);
    expect([...new Set(written)].sort()).toEqual(
      [...new Set([...read, 'limit', 'per_page'])].sort(),
    );
  });

  it('describes every field of every real answer', async () => {
    const answered = new Set<string>();
    for (const call of examples) {
      for (const format of ['json', 'form'] as const) {
        const { status, body } = await world.make(call, format);
        expect(status, `${call.name}: ${JSON.stringify(body)}`).toBeLessThan(300);
        assertDescribed(findAnswerSchema(call, status), body, call.name);
        // Every change says whether readers get it, and nothing else does.
        const isChange = call.method !== 'GET' && call.operation['x-key-scope'] !== RouteScope.read;
        const isSaid = JSON.stringify(body).includes('"publishing_problem":null');
        expect(isSaid, call.name).toBe(isChange && status !== 204);
        answered.add(call.operation.operationId);
      }
    }
    expect(answered.size).toBe(calls.length);
  });

  it('describes what a repeated deletion answers', async () => {
    const { api } = world;
    const made = { component_group: { name: 'Front', components: [] } };
    const group = await api.call({ method: 'POST', path: '/component-groups', body: made });
    const incident = await api.call({
      ...{ method: 'POST', path: '/incidents' },
      body: { incident: { name: 'Down', body: 'We are looking.' } },
    });
    for (const [path, id, shape] of [
      ['/component-groups', group.body.id, 'DeletedComponentGroup'],
      ['/incidents', incident.body.id, 'DeletedIncident'],
    ] as const) {
      const headers = { 'Idempotency-Key': `delete ${shape}` };
      const deletion = { method: 'DELETE', path: `${path}/${String(id)}`, headers };
      const answers = [await api.call(deletion), await api.call(deletion)];
      const validate = compile({ $ref: `#/components/schemas/${shape}` });
      for (const { status, body } of answers) {
        expect([status, validate(body) ? [] : validate.errors]).toEqual([200, []]);
      }
    }
  });

  it('describes the answers that say no', async () => {
    const validate = compile({ $ref: '#/components/schemas/Error' });
    const { api } = world;
    const list = calls.find(({ operation }) => operation.operationId === 'listComponents');
    const create = calls.find(({ operation }) => operation.operationId === 'createComponent');
    api.screens.access.clock.advance(60_000);
    const readKey = await api.makeKey({ id: 'viewer', scope: 'read' });
    const asViewer = { Authorization: `Bearer ${readKey}` };
    const post = { method: 'POST', path: '/components' };
    const refused = [
      [list, 401, await api.call({ path: '/components', headers: { Authorization: null } })],
      [list, 400, await api.call({ path: '/components?page=0' })],
      [create, 403, await api.call({ ...post, body: {}, headers: asViewer })],
      [create, 422, await api.call({ ...post, body: {} })],
      [create, 413, await api.call({ ...post, body: { x: 'x'.repeat(300_000) } })],
    ] as const;
    for (const [call, status, answer] of refused) {
      expect(answer.status).toBe(status);
      expect(validate(answer.body)).toBe(true);
      expect(call && findAnswerSchema(call, status)).toEqual({
        $ref: '#/components/schemas/Error',
      });
    }
  });

  it('gives examples that fit what it says', () => {
    for (const { operation } of calls) {
      const answers = Object.values(operation.responses).filter((answer) => !('$ref' in answer));
      const media = [operation.requestBody, ...answers].flatMap((part) =>
        part !== undefined && 'content' in part ? Object.values(part.content ?? {}) : [],
      );
      for (const { schema, examples: values } of media) {
        const validate = compile(schema);
        for (const { value } of Object.values(values)) {
          expect(validate(value) ? [] : validate.errors, operation.operationId).toEqual([]);
        }
      }
    }
  });

  it("holds no key, no address and no name of anybody's page, and nothing internal", () => {
    const text = JSON.stringify(document);
    const addresses = text.match(/https?:\/\/[^/"\s]+/g) ?? [];
    expect([...new Set(addresses)].sort()).toEqual([
      ...['https://status-admin.example.com', 'https://status.example.com'],
    ]);
    for (const word of ['Larkmoor', adminOrigin, 'secret-of', 'Exception', 'apiToken', 'SELECT']) {
      expect(text).not.toContain(word);
    }
  });
});
