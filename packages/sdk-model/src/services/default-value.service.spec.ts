import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IParameterModel } from '../interfaces/i-parameter-model.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/** The config: one `things` resource whose `list` method the spec's operation binds. */
const thingsConfig = `organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  things:
    methods:
      list: get /things
`;

/**
 * Writes a spec whose `get /things` has the query parameters given, each as a flow mapping line.
 *
 * @param parameters - the parameter lines, indented eight spaces by this function.
 * @param schemas - extra component schema lines, indented four spaces; none gives a placeholder.
 * @returns the spec text.
 */
function thingsSpec(parameters: readonly string[], schemas = ''): string {
  return `openapi: 3.1.0
info: { title: Things, version: 1.0.0 }
components:
  schemas:
${schemas === '' ? '    Unused: { type: string }\n' : schemas}paths:
  /things:
    get:
      parameters:
${parameters.map((line) => `        - ${line}`).join('\n')}
      responses: { '204': { description: ok } }
`;
}

/** The InvalidDefault findings, as `[severity, pointer]`. */
function findInvalidDefaults(
  diagnostics: readonly IDiagnostic[],
): Array<[DiagnosticSeverity, string | undefined]> {
  return diagnostics
    .filter(({ code }) => code === 'OAS/InvalidDefault')
    .map(({ severity, location }) => [severity, location.spec?.jsonPointer]);
}

/** The one parameter of `things.list`. */
function buildParameter(
  method: IMethodModel | undefined,
  wireName: string,
): IParameterModel | undefined {
  return method?.parameters.find((parameter) => parameter.wireName === wireName);
}

describe('DefaultValueService, through x-stainless-useDefault (F19)', () => {
  it.each([
    ['an integer default on an integer', '{ type: integer }', '10', 10],
    ['an enum member on an enum', '{ type: string, enum: [asc, desc] }', 'asc', 'asc'],
    [
      'a string array on an array of strings',
      '{ type: array, items: { type: string } }',
      '[a, b]',
      ['a', 'b'],
    ],
    [
      'an object with declared keys',
      '{ type: object, properties: { id: { type: string } } }',
      '{ id: x }',
      { id: 'x' },
    ],
  ])('keeps %s', async (_title, schema, value, expected) => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec([
        `{ name: probe, in: query, x-stainless-useDefault: true, schema: { allOf: [${schema}], default: ${value} } }`,
      ]),
      thingsConfig,
    );
    const probe = buildParameter(model.resources[0]?.methods[0], 'probe');

    expect(findInvalidDefaults(diagnostics)).toEqual([]);
    expect(probe?.isDefaultSent).toBe(true);
    expect(probe?.defaultValue).toEqual(expected);
  });

  it.each([
    [
      'a string default on an integer',
      '{ type: integer, default: ten }',
      '/paths/~1things/get/parameters/0/schema/default',
    ],
    [
      'a fractional default on an integer',
      '{ type: integer, default: 1.5 }',
      '/paths/~1things/get/parameters/0/schema/default',
    ],
    [
      'a value that is not an enum member',
      '{ type: string, enum: [asc, desc], default: up }',
      '/paths/~1things/get/parameters/0/schema/default',
    ],
    [
      'an array item of the wrong type',
      '{ type: array, items: { type: integer }, default: [1, b] }',
      '/paths/~1things/get/parameters/0/schema/default',
    ],
    [
      'an object key the schema does not declare',
      '{ type: object, properties: { id: { type: string } }, additionalProperties: false, default: { name: x } }',
      '/paths/~1things/get/parameters/0/schema/default',
    ],
  ])('ignores %s with OAS/InvalidDefault at the default', async (_title, schema, pointer) => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec([`{ name: probe, in: query, x-stainless-useDefault: true, schema: ${schema} }`]),
      thingsConfig,
    );
    const probe = buildParameter(model.resources[0]?.methods[0], 'probe');

    expect(findInvalidDefaults(diagnostics)).toEqual([[DiagnosticSeverity.note, pointer]]);
    expect(probe?.defaultValue).toBeNull();
    expect(probe?.isDefaultSent).toBe(true);
  });

  it('locates the finding at the default of the schema a $ref names', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec(
        [
          "{ name: probe, in: query, x-stainless-useDefault: true, schema: { $ref: '#/components/schemas/Limit' } }",
        ],
        '    Limit: { type: integer, default: ten }\n',
      ),
      thingsConfig,
    );

    expect(findInvalidDefaults(diagnostics)).toEqual([
      [DiagnosticSeverity.note, '/components/schemas/Limit/default'],
    ]);
    expect(buildParameter(model.resources[0]?.methods[0], 'probe')?.defaultValue).toBeNull();
  });

  it('carries a default that is not sent without checking it', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      thingsSpec(['{ name: probe, in: query, schema: { type: integer, default: ten } }']),
      thingsConfig,
    );

    expect(findInvalidDefaults(diagnostics)).toEqual([]);
    expect(buildParameter(model.resources[0]?.methods[0], 'probe')).toMatchObject({
      defaultValue: 'ten',
      isDefaultSent: false,
    });
  });

  describe('on declared models and composed objects', () => {
    const modelsConfig = thingsConfig.replace(
      '    methods:',
      '    models: { thing: Thing, base: Base }\n    methods:',
    );
    const modelSchemas = [
      '    Thing: { type: object, properties: { status: { type: string } } }',
      '    Base: { type: object, properties: { status: { type: string } } }',
      '',
    ].join('\n');

    it('a useDefault {status: 1} on a declared model whose status is a string raises OAS/InvalidDefault', async () => {
      const { model, diagnostics } = await buildInlineSdkModel(
        thingsSpec(
          [
            "{ name: probe, in: query, x-stainless-useDefault: true, schema: { $ref: '#/components/schemas/Thing', default: { status: 1 } } }",
          ],
          modelSchemas,
        ),
        modelsConfig,
      );

      expect(findInvalidDefaults(diagnostics)).toEqual([
        [DiagnosticSeverity.note, '/paths/~1things/get/parameters/0/schema/default'],
      ]);
      expect(buildParameter(model.resources[0]?.methods[0], 'probe')?.defaultValue).toBeNull();
    });

    it('keeps a fitting default on a declared model', async () => {
      const { model, diagnostics } = await buildInlineSdkModel(
        thingsSpec(
          [
            "{ name: probe, in: query, x-stainless-useDefault: true, schema: { $ref: '#/components/schemas/Thing', default: { status: open } } }",
          ],
          modelSchemas,
        ),
        modelsConfig,
      );

      expect(findInvalidDefaults(diagnostics)).toEqual([]);
      expect(buildParameter(model.resources[0]?.methods[0], 'probe')?.defaultValue).toEqual({
        status: 'open',
      });
    });

    it('a fitting default on a composed object is sent', async () => {
      const { model, diagnostics } = await buildInlineSdkModel(
        thingsSpec(
          [
            "{ name: probe, in: query, x-stainless-useDefault: true, schema: { allOf: [{ $ref: '#/components/schemas/Base' }, { type: object, properties: { size: { type: integer } } }], default: { status: open, size: 2 } } }",
          ],
          modelSchemas,
        ),
        modelsConfig,
      );

      expect(findInvalidDefaults(diagnostics)).toEqual([]);
      expect(buildParameter(model.resources[0]?.methods[0], 'probe')).toMatchObject({
        defaultValue: { status: 'open', size: 2 },
        isDefaultSent: true,
      });
    });

    it('ignores a default on a composed object whose composed model property it does not fit', async () => {
      const { model, diagnostics } = await buildInlineSdkModel(
        thingsSpec(
          [
            "{ name: probe, in: query, x-stainless-useDefault: true, schema: { allOf: [{ $ref: '#/components/schemas/Base' }, { type: object, properties: { size: { type: integer } } }], default: { status: 1, size: 2 } } }",
          ],
          modelSchemas,
        ),
        modelsConfig,
      );

      expect(findInvalidDefaults(diagnostics)).toHaveLength(1);
      expect(buildParameter(model.resources[0]?.methods[0], 'probe')?.defaultValue).toBeNull();
    });
  });

  describe('models typed for both sides (direction null)', () => {
    const modelsConfig = thingsConfig.replace(
      '    methods:',
      '    models: { thing: Thing }\n    methods:',
    );

    it('keeps a default that names a readOnly key of a declared model', async () => {
      const { model, diagnostics } = await buildInlineSdkModel(
        thingsSpec(
          [
            "{ name: probe, in: query, x-stainless-useDefault: true, schema: { $ref: '#/components/schemas/Thing', default: { id: abc } } }",
          ],
          '    Thing: { type: object, properties: { id: { type: string, readOnly: true } } }\n',
        ),
        modelsConfig,
      );

      expect(findInvalidDefaults(diagnostics)).toEqual([]);
      expect(buildParameter(model.resources[0]?.methods[0], 'probe')?.defaultValue).toEqual({
        id: 'abc',
      });
    });

    it('marks a property writeOnly on its own schema or beside it in allOf, not through a $ref', async () => {
      const { model } = await buildInlineSdkModel(
        thingsSpec(
          ['{ name: probe, in: query, schema: { type: string } }'],
          [
            '    Plain: { type: string }',
            '    Hidden: { type: string, writeOnly: true }',
            '    Thing:',
            '      type: object',
            '      properties:',
            '        own: { type: string, writeOnly: true }',
            '        beside: { allOf: [{ type: string }, { writeOnly: true }] }',
            "        viaRef: { $ref: '#/components/schemas/Hidden' }",
            "        plain: { $ref: '#/components/schemas/Plain' }",
            '',
          ].join('\n'),
        ),
        modelsConfig,
      );
      const thing = model.models.find(({ name }) => name === 'Thing');

      expect(thing?.properties.map(({ wireName, isWriteOnly }) => [wireName, isWriteOnly])).toEqual(
        [
          ['beside', true],
          ['own', true],
          ['plain', false],
          ['viaRef', false],
        ],
      );
    });
  });

  describe('on a normalizer V2 shared type', () => {
    const sharedSchemas = [
      '    Filter: { type: object, properties: { status: { type: string }, id: { type: string, readOnly: true } } }',
      '',
    ].join('\n');
    const sharedParameters = (value: string): string[] => [
      `{ name: probe, in: query, x-stainless-useDefault: true, schema: { type: object, properties: { first: { $ref: '#/components/schemas/Filter' }, second: { $ref: '#/components/schemas/Filter' } }, default: ${value} } }`,
    ];
    const edition = `edition: 2026-05-06\n${thingsConfig}`;

    it('ignores a default that does not fit the shared type', async () => {
      const { model, diagnostics } = await buildInlineSdkModel(
        thingsSpec(sharedParameters('{ first: { status: 1 } }'), sharedSchemas),
        edition,
      );

      expect(findInvalidDefaults(diagnostics)).toHaveLength(1);
      expect(buildParameter(model.resources[0]?.methods[0], 'probe')?.defaultValue).toBeNull();
    });

    it('keeps a fitting default and carries the readOnly mark in the shared model', async () => {
      const { model, diagnostics } = await buildInlineSdkModel(
        thingsSpec(sharedParameters('{ first: { status: open, id: abc } }'), sharedSchemas),
        edition,
      );
      const shared = model.models.filter(({ resourcePath }) => resourcePath[0] === '$shared');

      expect(findInvalidDefaults(diagnostics)).toEqual([]);
      expect(buildParameter(model.resources[0]?.methods[0], 'probe')?.defaultValue).toEqual({
        first: { status: 'open', id: 'abc' },
      });
      expect(
        shared
          .flatMap(({ properties }) => properties)
          .map(({ wireName, isReadOnly }) => [wireName, isReadOnly]),
      ).toEqual([
        ['id', true],
        ['status', false],
      ]);
    });
  });
});
