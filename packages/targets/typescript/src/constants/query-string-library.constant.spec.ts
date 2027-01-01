import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type ISdkModel, RequestEncoding, TypeReferenceKind } from '@stainlex/sdk-model';
import { afterAll, describe, expect, it } from 'vitest';

import { buildModel } from '../test-support/sdk-pipeline.spec-support.js';
import {
  isQueryStringLibraryShipped,
  isScalarQueryEncoderShipped,
} from './query-string-library.constant.js';

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-query-string-library-rule-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the SDK model of a spec whose `GET /items` and `GET /items/notes` take the given query
 * parameter lines, bound as `items.list` and `items.notes.list`, with an object model `Filter`.
 *
 * @param itemParameterLines - `GET /items`'s parameter list entries, indented ten spaces.
 * @param noteParameterLines - `GET /items/notes`'s, likewise.
 */
function buildQueryModel(
  itemParameterLines: readonly string[],
  noteParameterLines: readonly string[] = [
    '        - { name: page, in: query, schema: { type: integer } }',
  ],
): Promise<ISdkModel> {
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Items API, version: 1.0.0 }',
    'paths:',
    '  /items:',
    '    get:',
    '      parameters:',
    ...itemParameterLines,
    "      responses: { '204': { description: ok } }",
    '  /items/notes:',
    '    get:',
    '      parameters:',
    ...noteParameterLines,
    "      responses: { '204': { description: ok } }",
    'components:',
    '  schemas:',
    '    Filter:',
    '      type: object',
    '      properties: { status: { type: string } }',
    '',
  ].join('\n');
  const configYaml = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'targets:',
    '  typescript: { package_name: acme }',
    'resources:',
    '  items:',
    '    models: { filter: Filter }',
    '    methods:',
    '      list: get /items',
    '    subresources:',
    '      notes:',
    '        methods:',
    '          list: get /items/notes',
    '',
  ].join('\n');
  return buildModel(temporaryDirectory, specYaml, configYaml);
}

/** A primitive `GET /items` query parameter, beside the one under test. */
const limitLine = '        - { name: limit, in: query, schema: { type: integer } }';

describe('isQueryStringLibraryShipped (hypeman-ts H1-qs trigger, UNCONFIRMED)', () => {
  it('is false for an SDK with only primitive query parameters: a scalar, an enum, an array of strings and an untyped value', async () => {
    const model = await buildQueryModel([
      limitLine,
      '        - { name: state, in: query, schema: { type: string, enum: [Running, Stopped] } }',
      '        - { name: ids, in: query, schema: { type: array, items: { type: string } } }',
      '        - { name: anything, in: query, schema: {} }',
    ]);

    expect(isQueryStringLibraryShipped(model)).toBe(false);
  });

  it('is true for an array of objects', async () => {
    const model = await buildQueryModel([
      limitLine,
      '        - name: items',
      '          in: query',
      '          schema: { type: array, items: { type: object, properties: { name: { type: string } } } }',
    ]);

    expect(isQueryStringLibraryShipped(model)).toBe(true);
  });

  it('is true for a union with an object variant', async () => {
    const model = await buildQueryModel([
      limitLine,
      '        - name: selector',
      '          in: query',
      '          schema: { oneOf: [{ type: string }, { type: object, properties: { id: { type: string } } }] }',
    ]);

    expect(isQueryStringLibraryShipped(model)).toBe(true);
  });

  it('is true for a declared object model', async () => {
    const model = await buildQueryModel([
      limitLine,
      "        - { name: filter, in: query, style: deepObject, explode: true, schema: { $ref: '#/components/schemas/Filter' } }",
    ]);

    expect(isQueryStringLibraryShipped(model)).toBe(true);
  });

  it('ends, false, on a model whose non-object type refers back to itself', async () => {
    const model = await buildQueryModel([
      limitLine,
      "        - { name: filter, in: query, style: deepObject, explode: true, schema: { $ref: '#/components/schemas/Filter' } }",
    ]);
    const selfReference = {
      kind: TypeReferenceKind.model,
      name: 'Filter',
      isNullable: false,
      isEmptyObject: false,
    } as const;
    const cyclic: ISdkModel = {
      ...model,
      models: model.models.map((definition) =>
        definition.name === 'Filter' ? { ...definition, nonObjectType: selfReference } : definition,
      ),
    };

    expect(isQueryStringLibraryShipped(cyclic)).toBe(false);
  });

  it('is false for an object sent as one JSON string (`content`)', async () => {
    const model = await buildQueryModel([
      limitLine,
      '        - name: filter',
      '          in: query',
      '          content: { application/json: { schema: { type: object, properties: { status: { type: string } } } } }',
    ]);

    expect(isQueryStringLibraryShipped(model)).toBe(false);
  });

  it('is false for an object query parameter left out of TypeScript', async () => {
    const model = await buildQueryModel([
      limitLine,
      '        - name: filter',
      '          in: query',
      '          schema:',
      '            type: object',
      '            x-stainless-skip: [typescript]',
      '            properties: { status: { type: string } }',
    ]);

    expect(isQueryStringLibraryShipped(model)).toBe(false);
  });

  it("is true for an object query parameter on a sub-resource's method", async () => {
    const model = await buildQueryModel(
      [limitLine],
      [
        '        - name: filter',
        '          in: query',
        '          style: deepObject',
        '          explode: true',
        '          schema: { type: object, properties: { status: { type: string } } }',
      ],
    );

    expect(isQueryStringLibraryShipped(model)).toBe(true);
  });
});

describe('isScalarQueryEncoderShipped (isaacus-typescript-3c85fd30 stringifyQuery trigger, UNCONFIRMED)', () => {
  it.each([
    ['scalars alone', limitLine, true],
    [
      'an enum',
      '        - { name: state, in: query, schema: { type: string, enum: [Running, Stopped] } }',
      true,
    ],
    [
      'a union of scalars',
      '        - { name: at, in: query, schema: { oneOf: [{ type: string }, { type: integer }] } }',
      true,
    ],
    [
      'an array of strings, which the SDK itself sends',
      '        - { name: ids, in: query, schema: { type: array, items: { type: string } } }',
      false,
    ],
    [
      'a union with an array variant',
      '        - { name: ids, in: query, schema: { oneOf: [{ type: string }, { type: array, items: { type: string } }] } }',
      false,
    ],
    ['a value with no type', '        - { name: anything, in: query, schema: {} }', false],
    [
      'a declared object model',
      "        - { name: filter, in: query, style: deepObject, explode: true, schema: { $ref: '#/components/schemas/Filter' } }",
      false,
    ],
  ])('for %s', async (_case, parameterLine, isShipped) => {
    expect(isScalarQueryEncoderShipped(await buildQueryModel([parameterLine]))).toBe(isShipped);
  });

  it('is false for a form-urlencoded body, which the same encoder writes', async () => {
    const model = await buildQueryModel([limitLine]);
    const withForm: ISdkModel = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) => ({
          ...method,
          requestEncoding: RequestEncoding.formUrlEncoded,
        })),
      })),
    };

    expect(isScalarQueryEncoderShipped(withForm)).toBe(false);
  });
});
