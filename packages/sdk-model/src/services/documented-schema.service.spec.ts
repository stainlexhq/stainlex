import { beforeAll, describe, expect, it } from 'vitest';

import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IDocumentedSchemas } from '../interfaces/i-documented-schemas.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';

const schemas = '/components/schemas';

const specYaml = `
openapi: 3.0.3
info: { title: Errors API, version: 1.0.0 }
paths:
  /things:
    get:
      responses:
        '200': { description: A thing., content: { application/json: { schema: { $ref: '#${schemas}/Thing' } } } }
        '400': { description: Failed., content: { application/json: { schema: { $ref: '#${schemas}/Problem' } } } }
        '409':
          description: Failed.
          content: { application/json: { schema: { type: object, properties: { b: { type: string }, a: { $ref: '#${schemas}/Detail' } } } } }
        '500': { description: Failed., content: { application/json: { schema: { $ref: '#${schemas}/Missing' } } } }
components:
  schemas:
    Thing: { type: object, properties: { id: { type: string } } }
    Problem:
      type: object
      required: [code]
      properties:
        thing: { $ref: '#${schemas}/Thing' }
        cause: { $ref: '#${schemas}/Problem' }
        details: { type: array, items: { $ref: '#${schemas}/Detail' } }
        code: { $ref: '#${schemas}/Code' }
        clash: { $ref: '#${schemas}/Clash' }
    Code: { type: string, enum: [a, b] }
    Detail: { type: object, nullable: true, description: What failed., properties: { field: { type: string } } }
    Clash: { oneOf: [{ $ref: '#${schemas}/Thing' }, { $ref: '#${schemas}/Detail' }] }
    Other: { type: object, properties: { x: { type: string } } }
`;

const configYaml = `
organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  things:
    models: { thing: Thing, clash: Other }
    methods: { retrieve: get /things }
targets:
  typescript: { package_name: acme }
`;

let build: IInlineBuild;
let documentedSchemas: IDocumentedSchemas;

/** Lists an object's fields: each name with the name of the type it refers to, or its kind. */
function listFields(type: TypeReference | null | undefined): string[] {
  const toText = (field: TypeReference): string => {
    if (field.kind === TypeReferenceKind.array) {
      return `[${toText(field.items)}]`;
    }
    return field.kind === TypeReferenceKind.model ? field.name : field.kind;
  };
  return type?.kind === TypeReferenceKind.object
    ? type.properties.map(({ wireName, type: field }) => `${wireName}: ${toText(field)}`)
    : [];
}

beforeAll(async () => {
  build = await buildInlineSdkModel(specYaml, configYaml);
  documentedSchemas = build.model.documentedSchemas;
});

describe('DocumentedSchemaService (R76)', () => {
  it('names the schema of an error, and gives its fields in the shared order', () => {
    expect(documentedSchemas.buildType(`${schemas}/Problem`)).toMatchObject({
      kind: TypeReferenceKind.model,
      name: 'Problem',
    });
    expect(listFields(documentedSchemas.findSchema('Problem')?.type)).toEqual([
      'code: enum',
      `cause: Problem`,
      `clash: ${schemas}/Clash`,
      'details: [Detail]',
      'thing: Thing',
    ]);
  });

  it('types an inline body, naming what it refers to', () => {
    const method = build.model.resources[0]?.methods[0];
    const pointer = method?.errorResponses[1]?.schemaPointer ?? '';
    expect(pointer).toBe('/paths/~1things/get/responses/409/content/application~1json/schema');
    expect(listFields(documentedSchemas.buildType(pointer))).toEqual(['a: Detail', 'b: primitive']);
  });

  it('keeps the description and the nullability of a schema that is no model', () => {
    expect(documentedSchemas.findSchema('Detail')).toMatchObject({
      type: { isNullable: true },
      description: 'What failed.',
    });
  });

  it('types a schema once', () => {
    expect(documentedSchemas.findSchema('Detail')).toBe(documentedSchemas.findSchema('Detail'));
  });

  it('knows no declared model and no missing schema, and raises no finding', () => {
    expect(documentedSchemas.findSchema('Thing')).toBeNull();
    expect(documentedSchemas.buildType(`${schemas}/Missing`)).toBeNull();
    expect(build.diagnostics.filter(({ location }) => location.spec !== null)).toEqual([]);
  });
});
