import type { IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import { UnmodelledShapeKind } from '../enums/unmodelled-shape-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/**
 * A spec with renamed query parameters, a response media type only Python uses, whole JSON bodies
 * of several shapes, a body with no schema, and a schemaless JSON response on a GET and a DELETE.
 */
const itemsSpec = `openapi: 3.1.0
info: { title: Items, version: 1.0.0 }
components:
  schemas:
    Item: { type: object, properties: { id: { type: string } } }
  responses:
    Report:
      description: The report.
      content:
        application/json:
          x-stainless-only: [python]
          schema: { $ref: '#/components/schemas/Item' }
paths:
  /items:
    get:
      parameters:
        - { name: limit, in: query, x-stainless-param: page_size, schema: { type: integer } }
        - name: q
          in: query
          schema: { type: string, x-stainless-override-schema: { type: string, x-stainless-param: query_text } }
        - { name: sort, in: query, x-stainless-param: false, schema: { type: string } }
      responses:
        '200':
          description: The items.
          content:
            application/json:
              x-stainless-only: [python]
              schema: { type: array, items: { $ref: '#/components/schemas/Item' } }
        '404':
          description: Missing.
          content:
            application/json:
              x-stainless-only: [python]
              schema: { type: object, properties: { message: { type: string } } }
    post:
      requestBody:
        required: true
        content:
          application/json:
            schema: { type: array, x-stainless-param: ItemBatch, items: { $ref: '#/components/schemas/Item' } }
      responses: { '204': { description: ok } }
  /items/{item_id}:
    get:
      parameters:
        - { name: item_id, in: path, required: true, schema: { type: string } }
      responses: { '200': { description: The item., content: { application/json: {} } } }
    delete:
      parameters:
        - { name: item_id, in: path, required: true, schema: { type: string } }
      responses: { '200': { description: Deleted., content: { application/json: {} } } }
  /items/free:
    post:
      requestBody:
        content: { application/json: { schema: { type: object, x-stainless-param: ItemMap, additionalProperties: { type: string } } } }
      responses: { '204': { description: ok } }
  /items/union:
    post:
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties: { id: { type: string } }
              oneOf: [{ required: [id] }, { properties: { name: { type: string } } }]
      responses: { '204': { description: ok } }
  /items/bare:
    post:
      requestBody: { content: { application/json: {} } }
      responses: { '204': { description: ok } }
  /items/extras:
    post:
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { id: { type: string } }, additionalProperties: true }
      responses: { '204': { description: ok } }
  /items/open:
    post:
      requestBody: { content: { application/json: { schema: { type: object } } } }
      responses: { '204': { description: ok } }
  /items/ping:
    post:
      requestBody:
        content: { application/json: { schema: { type: object, x-stainless-empty-object: true } } }
      responses: { '204': { description: ok } }
  /items/closed:
    post:
      requestBody:
        content: { application/json: { schema: { type: object, additionalProperties: false } } }
      responses: { '204': { description: ok } }
  /items/report:
    get:
      responses: { '200': { $ref: '#/components/responses/Report' } }
  /groups/{group_id}/items/{item_id}/batch:
    put:
      parameters:
        - { name: group_id, in: path, required: true, schema: { type: string } }
        - { name: item_id, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema: { type: array, items: { $ref: '#/components/schemas/Item' } }
      responses: { '204': { description: ok } }
  /groups/{group_id}/items/{item_id}/upload:
    put:
      parameters:
        - { name: group_id, in: path, required: true, schema: { type: string } }
        - { name: item_id, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content: { application/octet-stream: { schema: { type: string, format: binary } } }
      responses: { '204': { description: ok } }
`;

/** The config binding every operation of the spec to an `items` method. */
const itemsConfig = `organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  items:
    models: { item: Item }
    methods:
      list: get /items
      create: { endpoint: post /items, body_param_name: items }
      retrieve: get /items/{item_id}
      delete: delete /items/{item_id}
      create_free: post /items/free
      create_union: post /items/union
      create_bare: post /items/bare
      create_extras: post /items/extras
      open: post /items/open
      ping: post /items/ping
      close: post /items/closed
      report: get /items/report
      replace_batch: put /groups/{group_id}/items/{item_id}/batch
      upload: put /groups/{group_id}/items/{item_id}/upload
`;

/** The `items` method of this name. */
function findMethod(model: ISdkModel, name: string): IMethodModel {
  const method = model.resources[0]?.methods.find((candidate) => candidate.name === name);
  if (method === undefined) {
    throw new Error(`items.${name} was not built`);
  }
  return method;
}

/** The findings of one code, as `[code, pointer]`. */
function findingsOf(
  diagnostics: readonly IDiagnostic[],
  codePattern: RegExp,
  pointerPattern: RegExp,
): Array<[string, string | undefined]> {
  return diagnostics
    .filter(
      ({ code, location }) =>
        codePattern.test(code) && pointerPattern.test(location.spec?.jsonPointer ?? ''),
    )
    .map(({ code, location }) => [code, location.spec?.jsonPointer]);
}

describe('request placement in the SDK model (F6, F8, F19)', () => {
  it('names F8 (phase 2) as the owner of x-stainless-param: false (T40-d)', async () => {
    const { diagnostics } = await buildInlineSdkModel(itemsSpec, itemsConfig);

    const finding = diagnostics.find(
      ({ location }) =>
        location.spec?.jsonPointer === '/paths/~1items/get/parameters/2/x-stainless-param',
    );
    expect(finding?.code).toBe('Config/NotYetHonoured');
    expect(finding?.message).toMatch(/^x-stainless-param is not honoured yet; /);
    expect(finding?.detail).toBe('Owner: F8 (phase 2).');
  });

  it('makes a bare object body a free-form map, and an empty or closed one its named empty interface (T40-a, T40-b)', async () => {
    const { model } = await buildInlineSdkModel(itemsSpec, itemsConfig);

    const open = findMethod(model, 'open');
    expect(open).toMatchObject({ bodyParameterName: 'body', paramsTypeName: null });
    expect(open.parameters[0]?.type).toMatchObject({
      kind: TypeReferenceKind.object,
      additionalProperties: { kind: TypeReferenceKind.primitive, primitive: PrimitiveKind.unknown },
    });
    for (const [name, typeName] of [
      ['ping', 'ItemPingParams'],
      ['close', 'ItemCloseParams'],
    ]) {
      const method = findMethod(model, name ?? '');
      expect(method).toMatchObject({ paramsTypeName: typeName, unmodelledShapes: [] });
      expect(method.parameters[0]).toMatchObject({ isPositional: true });
      expect(method.parameters[0]?.type).toMatchObject({
        kind: TypeReferenceKind.object,
        description: null,
        isEmptyObject: true,
        nestedName: { parentNames: [], name: typeName },
      });
    }
  });

  it('carries x-stainless-only on a success response reached through components.responses', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(itemsSpec, itemsConfig);

    expect(findMethod(model, 'report').responseMediaTypes[0]?.excludedTargets).toContain(
      'typescript',
    );
    expect(findingsOf(diagnostics, /./, /^\/components\/responses\/.*x-stainless-only$/)).toEqual(
      [],
    );
  });

  it('renames a parameter by x-stainless-param on it or on its schema, and keeps false, and a name on a body sent whole, not honoured (40-R1)', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(itemsSpec, itemsConfig);

    expect(
      findMethod(model, 'list').parameters.map(({ wireName, name, location }) => [
        wireName,
        name,
        location,
      ]),
    ).toEqual([
      ['limit', 'page_size', ParameterLocation.query],
      ['q', 'query_text', ParameterLocation.query],
      ['sort', 'sort', ParameterLocation.query],
    ]);
    expect(findingsOf(diagnostics, /./, /x-stainless-param$/)).toEqual([
      ['Config/NotYetHonoured', '/paths/~1items/get/parameters/2/x-stainless-param'],
      [
        'Config/NotYetHonoured',
        '/paths/~1items/post/requestBody/content/application~1json/schema/x-stainless-param',
      ],
      [
        'Config/NotYetHonoured',
        '/paths/~1items~1free/post/requestBody/content/application~1json/schema/x-stainless-param',
      ],
    ]);
  });

  it('carries x-stainless-only on the success response media type, and not on another status (F8)', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(itemsSpec, itemsConfig);

    const [mediaType, ...others] = findMethod(model, 'list').responseMediaTypes;
    expect(others).toEqual([]);
    expect(mediaType?.mediaType).toBe('application/json');
    expect(mediaType?.excludedTargets).toContain('typescript');
    expect(mediaType?.excludedTargets).not.toContain('python');
    expect(findingsOf(diagnostics, /./, /x-stainless-only$/)).toEqual([
      [
        'Config/NotYetHonoured',
        '/paths/~1items/get/responses/404/content/application~1json/x-stainless-only',
      ],
    ]);
  });

  it('makes an array, a free-form and a union body one positional parameter, with no params type', async () => {
    const { model } = await buildInlineSdkModel(itemsSpec, itemsConfig);

    for (const [name, bodyName] of [
      ['create', 'items'],
      ['create_free', 'body'],
      ['create_union', 'body'],
    ]) {
      const method = findMethod(model, name ?? '');
      expect(method).toMatchObject({
        bodyParameterName: bodyName,
        paramsTypeName: null,
        unmodelledShapes: [],
      });
      expect(method.parameters).toEqual([
        expect.objectContaining({
          wireName: bodyName,
          name: bodyName,
          location: ParameterLocation.body,
          isPositional: true,
        }),
      ]);
    }
    expect(findMethod(model, 'create').parameters[0]?.type).toMatchObject({
      kind: TypeReferenceKind.array,
      items: { kind: TypeReferenceKind.model, name: 'Item' },
    });
  });

  it('makes a whole JSON body beside a path params field a params field named body, after the path field (CF-M2c 1)', async () => {
    const { model } = await buildInlineSdkModel(itemsSpec, itemsConfig);

    const method = findMethod(model, 'replace_batch');
    expect(method.bodyParameterName).toBe('body');
    expect(
      method.parameters.map(({ wireName, location, isPositional }) => [
        wireName,
        location,
        isPositional,
      ]),
    ).toEqual([
      ['item_id', ParameterLocation.path, true],
      ['group_id', ParameterLocation.path, false],
      ['body', ParameterLocation.body, false],
    ]);
  });

  it('keeps a binary body beside a path params field positional: only a JSON body moves into params', async () => {
    const { model } = await buildInlineSdkModel(itemsSpec, itemsConfig);

    expect(
      findMethod(model, 'upload').parameters.find(({ wireName }) => wireName === 'body'),
    ).toMatchObject({ location: ParameterLocation.body, isPositional: true });
  });

  it('makes a body with no schema one whole-body parameter typed unknown, and records properties beside additionalProperties as unmodelled (F19, R34, M2-Q46)', async () => {
    const { model } = await buildInlineSdkModel(itemsSpec, itemsConfig);

    const bare = findMethod(model, 'create_bare');
    expect(bare).toMatchObject({ bodyParameterName: 'body', unmodelledShapes: [] });
    expect(bare.parameters).toHaveLength(1);
    expect(bare.parameters[0]).toMatchObject({
      wireName: 'body',
      isPositional: true,
      isRequired: false,
      location: ParameterLocation.body,
      type: { kind: TypeReferenceKind.primitive, primitive: PrimitiveKind.unknown },
    });
    expect(findMethod(model, 'create_extras').unmodelledShapes).toEqual([
      {
        kind: UnmodelledShapeKind.jsonBodyWithoutFields,
        specPointer: '/paths/~1items~1extras/post/requestBody',
      },
    ]);
  });

  it('types a schemaless JSON DELETE response void, and a schemaless GET unknown with Schema/TypeMissing (40-R2)', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(itemsSpec, itemsConfig);

    expect(findMethod(model, 'delete')).toMatchObject({
      responseType: null,
      responseMediaType: 'application/json',
    });
    expect(findMethod(model, 'retrieve').responseType).toMatchObject({
      kind: TypeReferenceKind.primitive,
      primitive: PrimitiveKind.unknown,
    });
    expect(findingsOf(diagnostics, /^Schema\/TypeMissing$/, /./)).toEqual([
      [
        'Schema/TypeMissing',
        '/paths/~1items~1{item_id}/get/responses/200/content/application~1json',
      ],
    ]);
  });
});
