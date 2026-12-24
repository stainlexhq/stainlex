import { describe, expect, it } from 'vitest';

import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IParameterModel } from '../interfaces/i-parameter-model.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/**
 * A body shaped as the benchmark's `telemetry/live-tail` filters (ruling D1-a): `filters` lists
 * `FilterNode`, an undeclared union of a group, which lists `FilterNode` again, and a leaf. Beside it,
 * `note` is `{}`, an `unknown` that is not cut.
 */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Tail API, version: 1.0.0 }',
  'paths:',
  '  /tails:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              properties:',
  "                filters: { type: array, items: { $ref: '#/components/schemas/FilterNode' } }",
  '                note: {}',
  "      responses: { '204': { description: Done. } }",
  'components:',
  '  schemas:',
  '    FilterNode:',
  '      anyOf:',
  '        - type: object',
  '          required: [kind, filters]',
  '          properties:',
  '            kind: { type: string, enum: [group] }',
  "            filters: { type: array, minItems: 1, items: { $ref: '#/components/schemas/FilterNode' } }",
  "        - $ref: '#/components/schemas/FilterLeaf'",
  '    FilterLeaf:',
  '      type: object',
  '      properties: { key: { type: string } }',
].join('\n');

const config = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  '  typescript: { package_name: acme }',
  'resources:',
  '  tails:',
  '    methods:',
  '      create: post /tails',
  '',
].join('\n');

/** Finds a body parameter of `tails.create` by wire name, in the spec given. */
async function findBodyParameter(
  wireName: string,
  spec: string = specYaml,
): Promise<IParameterModel> {
  const { model } = await buildInlineSdkModel(spec, config);
  const parameter = model.resources[0]?.methods[0]?.parameters.find(
    (candidate) => candidate.wireName === wireName,
  );
  if (parameter === undefined) {
    throw new Error(`${wireName} was not built`);
  }
  return parameter;
}

describe('a recursive schema that is not a model (ruling D1-a)', () => {
  it('is cut to an unknown marked as the recursion cut, where it recurs inside a union', async () => {
    const filters = await findBodyParameter('filters');

    expect(filters.type).toMatchObject({
      kind: TypeReferenceKind.array,
      items: {
        kind: TypeReferenceKind.union,
        variants: [
          {
            type: {
              kind: TypeReferenceKind.object,
              properties: [
                {
                  wireName: 'filters',
                  type: {
                    kind: TypeReferenceKind.array,
                    items: {
                      kind: TypeReferenceKind.primitive,
                      primitive: PrimitiveKind.unknown,
                      isRecursionCut: true,
                    },
                  },
                },
                { wireName: 'kind' },
              ],
            },
          },
          { type: { kind: TypeReferenceKind.object } },
        ],
      },
    });
  });

  it('leaves an unknown that is not a recursion cut unmarked', async () => {
    const note = await findBodyParameter('note');

    expect(note.type).toMatchObject({
      kind: TypeReferenceKind.primitive,
      primitive: PrimitiveKind.unknown,
      isRecursionCut: false,
    });
  });
});

/**
 * A spec whose `tails.create` body has `pick`, where the cycle closes on a union variant (`A` lists
 * `B`, which lists `A` again, nullable), and `part`, where it closes on an `allOf` `$ref` (`C`
 * composes `D`, which composes `C` again). Review I2.
 */
const variantCycleSpecYaml = [
  'openapi: 3.0.3',
  'info: { title: Tail API, version: 1.0.0 }',
  'paths:',
  '  /tails:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              properties:',
  "                pick: { $ref: '#/components/schemas/A' }",
  "                part: { $ref: '#/components/schemas/C' }",
  "      responses: { '204': { description: Done. } }",
  'components:',
  '  schemas:',
  "    A: { anyOf: [{ $ref: '#/components/schemas/B' }, { type: string }] }",
  "    B: { anyOf: [{ $ref: '#/components/schemas/A', nullable: true }, { type: integer }] }",
  '    C:',
  '      type: object',
  '      properties: { x: { type: string } }',
  "      allOf: [{ $ref: '#/components/schemas/D' }]",
  '    D:',
  '      type: object',
  '      properties: { y: { type: string } }',
  "      allOf: [{ $ref: '#/components/schemas/C' }]",
].join('\n');

/** Lists every `unknown` in a type, depth first, through variants, items, properties and parts. */
function listUnknowns(type: TypeReference): TypeReference[] {
  switch (type.kind) {
    case TypeReferenceKind.primitive:
      return type.primitive === PrimitiveKind.unknown ? [type] : [];
    case TypeReferenceKind.array:
      return listUnknowns(type.items);
    case TypeReferenceKind.union:
      return type.variants.flatMap((variant) => listUnknowns(variant.type));
    case TypeReferenceKind.object:
      return [
        ...type.properties.flatMap((property) => listUnknowns(property.type)),
        ...type.unmergedTypes.flatMap(listUnknowns),
      ];
    case TypeReferenceKind.constant:
    case TypeReferenceKind.enum:
    case TypeReferenceKind.model:
      return [];
  }
}

describe('a recursion that closes on a union variant or an allOf $ref (ruling D1-a, review I2)', () => {
  it('marks the cut of a union variant, keeping its nullable', async () => {
    const pick = await findBodyParameter('pick', variantCycleSpecYaml);

    expect(listUnknowns(pick.type)).toEqual([
      expect.objectContaining({ isRecursionCut: true, isNullable: true }),
    ]);
  });

  it('marks the cut of an allOf entry', async () => {
    const part = await findBodyParameter('part', variantCycleSpecYaml);

    expect(listUnknowns(part.type)).toEqual([expect.objectContaining({ isRecursionCut: true })]);
  });
});
