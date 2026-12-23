import type { IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/** The config: one `things` resource whose `list` and `create` methods the spec's operations bind. */
const thingsConfig = `organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  things:
    models: { thing: Thing }
    methods:
      list: get /things
      create: post /things
`;

/** The parts of the spec each test fills in. */
interface IThingsSpecParts {
  /** Lines of the `Thing` schema after `type: object`, indented six spaces. */
  thing?: string;
  /** Lines added to the `get /things` operation, indented six spaces. */
  listOperation?: string;
  /** Parameter entries of `get /things`, indented eight spaces. */
  parameters?: string;
  /** The `post /things` JSON body schema, as a flow mapping. */
  body?: string;
  /** Extra component schemas, indented four spaces. */
  schemas?: string;
}

/**
 * Writes the spec: a `Thing` model that `get /things` returns, and a `post /things` body.
 *
 * @param parts - what each test fills in.
 * @returns the spec text.
 */
function thingsSpec(parts: IThingsSpecParts): string {
  return `openapi: 3.1.0
info: { title: Things, version: 1.0.0 }
components:
  schemas:
    Thing:
      type: object
${parts.thing ?? '      properties: { id: { type: string } }\n'}${parts.schemas ?? ''}paths:
  /things:
    get:
${parts.listOperation ?? ''}      parameters:
${parts.parameters ?? '        - { name: limit, in: query, schema: { type: integer } }\n'}      responses:
        '200':
          description: The thing.
          content: { application/json: { schema: { $ref: '#/components/schemas/Thing' } } }
    post:
      requestBody:
        content:
          application/json:
            schema: ${parts.body ?? '{ type: object, properties: { name: { type: string } } }'}
      responses: { '204': { description: Created. } }
`;
}

/** The findings of these codes, as `[code, pointer]`. */
function findingsOf(
  diagnostics: readonly IDiagnostic[],
  codePattern: RegExp,
): Array<[string, string | undefined]> {
  return diagnostics
    .filter(({ code }) => codePattern.test(code))
    .map(({ code, location }) => [code, location.spec?.jsonPointer]);
}

/** The `things` method of this name. */
function findMethod(model: ISdkModel, name: string): IMethodModel {
  const method = model.resources[0]?.methods.find((candidate) => candidate.name === name);
  if (method === undefined) {
    throw new Error(`things.${name} was not built`);
  }
  return method;
}

describe('x-stainless-override-schema (F8)', () => {
  it('checks the extensions inside the override, and reports one beside it as misplaced', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      properties:
        size:
          type: string
          x-stainless-terraform-configurability: computed
          x-stainless-override-schema:
            type: integer
            x-stainless-variantName: Count
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^OAS\/Extension/)).toEqual([
      [
        'OAS/ExtensionMisplaced',
        '/components/schemas/Thing/properties/size/x-stainless-terraform-configurability',
      ],
      [
        'OAS/ExtensionMisplaced',
        '/components/schemas/Thing/properties/size/x-stainless-override-schema/x-stainless-variantName',
      ],
    ]);
    expect(model.models[0]?.properties[0]?.type).toMatchObject({
      primitive: PrimitiveKind.integer,
    });
  });

  it('honours an extension inside the override of a declared model as on the model itself', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      properties: { id: { type: string } }
      x-stainless-override-schema:
        type: object
        x-stainless-go-rename-response-model: true
        properties: { id: { type: integer } }
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^(?:OAS\/Extension|Config\/NotYetHonoured)/)).toEqual([]);
    expect(model.models[0]?.keepsGoParamsName).toBe(true);
  });

  it('ignores an override that is not a schema with OAS/ExtensionShapeInvalid, rather than failing', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      properties:
        size:
          type: string
          x-stainless-override-schema: { allOf: oops }
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^OAS\/Extension/)).toEqual([
      [
        'OAS/ExtensionShapeInvalid',
        '/components/schemas/Thing/properties/size/x-stainless-override-schema',
      ],
    ]);
    expect(model.models[0]?.properties[0]?.type).toMatchObject({
      primitive: PrimitiveKind.string,
    });
  });
});

describe('carried property and parameter extensions (F8)', () => {
  it('reports the pagination-property keys other than purpose as not honoured, and an unknown purpose', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      properties:
        next:
          type: string
          x-stainless-pagination-property: { purpose: next_cursor_field, from_header: X-Next }
        page:
          type: string
          x-stainless-pagination-property: { purpose: next_page }
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^(?:OAS\/Extension|Config\/NotYetHonoured)/).sort()).toEqual([
      [
        'Config/NotYetHonoured',
        '/components/schemas/Thing/properties/next/x-stainless-pagination-property/from_header',
      ],
      [
        'OAS/ExtensionShapeInvalid',
        '/components/schemas/Thing/properties/page/x-stainless-pagination-property/purpose',
      ],
    ]);
    expect(model.models[0]?.properties.map(({ paginationPurpose }) => paginationPurpose)).toEqual([
      'next_cursor_field',
      null,
    ]);

    const fromHeaderNote = diagnostics.find(({ code }) => code === 'Config/NotYetHonoured');
    expect(fromHeaderNote?.message).toBe(
      "x-stainless-pagination-property.from_header is honoured in a pagination scheme's request and response fragments only, where Stainless documents it; on a spec schema it is ignored (F13: config placement only, a spec-schema overlay is phase 2).",
    );
  });

  it('reads a parameter default and pagination purpose through a $ref, and applies its empty-object flag after resolving', async () => {
    const { model } = await buildInlineSdkModel(
      thingsSpec({
        parameters: `        - name: limit
          in: query
          x-stainless-useDefault: true
          schema: { $ref: '#/components/schemas/Limit' }
        - name: filter
          in: query
          x-stainless-empty-object: true
          schema: { $ref: '#/components/schemas/Filter' }
`,
        schemas: `    Limit:
      type: integer
      default: 20
      x-stainless-pagination-property: { purpose: max_per_page }
    Filter: {}
`,
      }),
      thingsConfig,
    );

    const [filter, limit] = findMethod(model, 'list').parameters;
    expect(limit).toMatchObject({
      defaultValue: 20,
      isDefaultSent: true,
      paginationPurpose: 'max_per_page',
    });
    expect(filter?.type).toMatchObject({ isEmptyObject: true });
  });

  it('sends an empty-object JSON body whole, typed as its named empty interface (T40-b)', async () => {
    const { model } = await buildInlineSdkModel(
      thingsSpec({
        body: '{ type: object, x-stainless-empty-object: true, properties: { name: { type: string } } }',
      }),
      thingsConfig,
    );

    const create = findMethod(model, 'create');
    expect(create).toMatchObject({
      unmodelledShapes: [],
      bodyParameterName: 'body',
      paramsTypeName: 'ThingCreateParams',
    });
    expect(create.parameters[0]?.type).toMatchObject({
      kind: TypeReferenceKind.object,
      description: null,
      isEmptyObject: true,
      nestedName: { parentNames: [], name: 'ThingCreateParams' },
    });
  });

  it('reports Terraform extensions on an inline request-body property as not honoured', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        body: '{ type: object, properties: { name: { type: string, x-stainless-terraform-configurability: computed } } }',
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^Config\/NotYetHonoured$/)).toEqual([
      [
        'Config/NotYetHonoured',
        '/paths/~1things/post/requestBody/content/application~1json/schema/properties/name',
      ],
    ]);
  });

  it('reports x-stainless-empty-object on a typed schema that is not an object', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      properties:
        id: { type: string, x-stainless-empty-object: true }
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^OAS\/Extension/)).toEqual([
      [
        'OAS/ExtensionShapeInvalid',
        '/components/schemas/Thing/properties/id/x-stainless-empty-object',
      ],
    ]);
  });

  it('reports an x-stainless-naming category that is not a name', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      properties: { id: { type: string } }
      x-stainless-naming: { go: { '7': Seven, type_name: GoThing } }
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^OAS\/Extension/)).toEqual([
      ['OAS/ExtensionShapeInvalid', '/components/schemas/Thing/x-stainless-naming/go/7'],
    ]);
    expect(model.models[0]?.namingOverrides).toEqual([
      { target: 'go', category: 'type_name', name: 'GoThing' },
    ]);
  });
});

describe('fix round 2: placements and override residuals (F8)', () => {
  it('accepts x-stainless-empty-object on a 3.1 type list that names object', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      properties:
        meta:
          type: [object, 'null']
          additionalProperties: false
          x-stainless-empty-object: true
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^OAS\/Extension/)).toEqual([]);
  });

  it('accepts a pagination purpose on a component schema a parameter $refs', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        parameters:
          "        - { name: limit, in: query, schema: { $ref: '#/components/schemas/Limit' } }\n",
        schemas: `    Limit:
      type: integer
      x-stainless-pagination-property: { purpose: max_per_page }
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^OAS\/Extension/)).toEqual([]);
    expect(findMethod(model, 'list').parameters[0]?.paginationPurpose).toBe('max_per_page');
  });

  it('reports an extension deep in the schema an override replaces as misplaced', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      properties:
        id:
          type: string
          x-stainless-terraform-configurability: computed
      x-stainless-override-schema:
        type: object
        properties: { id: { type: integer } }
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^OAS\/Extension/)).toEqual([
      [
        'OAS/ExtensionMisplaced',
        '/components/schemas/Thing/properties/id/x-stainless-terraform-configurability',
      ],
    ]);
  });

  it('does not treat an override on an operation as replacing anything', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        listOperation:
          '      x-stainless-override-schema: { type: string }\n      x-stainless-snippets: { python: client.things.list() }\n',
      }),
      thingsConfig,
    );

    const findings = diagnostics.filter(({ code }) => code.startsWith('OAS/Extension'));
    expect(findings.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      ['OAS/ExtensionMisplaced', '/paths/~1things/get/x-stainless-override-schema'],
    ]);
    expect(findings[0]?.message).not.toContain('replaces');
  });

  it('applies an override inside an override, two levels deep, and reports what each replaces', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      properties:
        size:
          type: string
          x-stainless-override-schema:
            type: object
            properties:
              inner:
                type: string
                x-stainless-terraform-configurability: computed
                x-stainless-override-schema:
                  type: integer
                  x-stainless-terraform-configurability: optional
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^(?:OAS\/Extension|Config\/NotYetHonoured)/)).toEqual([
      [
        'OAS/ExtensionMisplaced',
        '/components/schemas/Thing/properties/size/x-stainless-override-schema/properties/inner/x-stainless-terraform-configurability',
      ],
    ]);
    expect(model.models[0]?.properties[0]?.type).toMatchObject({
      properties: [
        {
          wireName: 'inner',
          type: { primitive: PrimitiveKind.integer },
          terraform: { configurability: 'optional' },
        },
      ],
    });
  });

  it('keeps the declared model of an x-stainless-empty-object parameter and marks the reference (M58)', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec({
        parameters: `        - name: filter
          in: query
          x-stainless-empty-object: true
          schema: { $ref: '#/components/schemas/Thing' }
`,
      }),
      thingsConfig,
    );

    expect(findingsOf(diagnostics, /^Config\/NotYetHonoured$/)).toEqual([]);
    expect(findMethod(model, 'list').parameters[0]?.type).toEqual({
      kind: TypeReferenceKind.model,
      name: 'Thing',
      isNullable: false,
      isEmptyObject: true,
    });
  });

  it('names an x-stainless-empty-object property as a nested type, Thing.Everyone (R18, 39-R1)', async () => {
    const { model } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      properties:
        everyone: { type: object, additionalProperties: false, x-stainless-empty-object: true }
        tags: { type: object, additionalProperties: { type: string } }
`,
      }),
      thingsConfig,
    );

    const [everyone, tags] = model.models[0]?.properties ?? [];
    expect(everyone?.type).toMatchObject({
      kind: TypeReferenceKind.object,
      description: null,
      isEmptyObject: true,
      nestedName: { parentNames: ['Thing'], name: 'Everyone' },
    });
    expect(tags?.type).toMatchObject({ nestedName: null });
  });

  it('keeps a declared x-stainless-empty-object schema an object model with no properties', async () => {
    const { model } = await buildInlineSdkModel(
      thingsSpec({
        thing: `      additionalProperties: false
      x-stainless-empty-object: true
`,
      }),
      thingsConfig,
    );

    expect(model.models[0]).toMatchObject({ name: 'Thing', nonObjectType: null, properties: [] });
  });
});
