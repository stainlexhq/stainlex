import { describe, expect, it } from 'vitest';

import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { RequestEncoding } from '../enums/request-encoding.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IObjectTypeReference } from '../interfaces/i-object-type-reference.js';
import type { IParameterModel } from '../interfaces/i-parameter-model.js';
import type { IPropertyModel } from '../interfaces/i-property-model.js';
import type { IUnionTypeReference } from '../interfaces/i-union-type-reference.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import type { IPrimitiveTypeReference } from '../interfaces/i-primitive-type-reference.js';
import type { IModelTypeReference } from '../interfaces/i-model-type-reference.js';
import { isWholeBodySpread, placeWholeBody } from './whole-body-placement.constant.js';

/** A string type. */
const stringType: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** A required string path field `account_id`, in the params object. */
const accountId: IParameterModel = {
  wireName: 'account_id',
  name: 'account_id',
  specPointer: '/paths/~1a/put/parameters/0',
  location: ParameterLocation.path,
  type: stringType,
  contentMediaType: null,
  isRequired: true,
  isPositional: false,
  isSoftRequired: false,
  isClientManaged: false,
  description: null,
  defaultValue: null,
  isDefaultSent: false,
  paginationPurpose: null,
  deprecation: null,
  excludedTargets: [],
  cliDataAliases: [],
  example: null,
};

/** A required string body property of this name. */
function property(wireName: string): IPropertyModel {
  return {
    wireName,
    specPointer: `/components/schemas/V/properties/${wireName}`,
    type: stringType,
    isRequired: true,
    isReadOnly: false,
    isWriteOnly: false,
    description: null,
    paginationPurpose: null,
    deprecation: null,
    excludedTargets: [],
    terraform: null,
    defaultValue: null,
    cliDataAliases: [],
    example: null,
  };
}

/** An inline object variant holding these properties. */
function objectVariant(...wireNames: string[]): IObjectTypeReference {
  return {
    kind: TypeReferenceKind.object,
    properties: wireNames.map(property),
    additionalProperties: null,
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
  };
}

/** An `anyOf` of these variant types. */
function anyOf(...types: TypeReference[]): IUnionTypeReference {
  return {
    kind: TypeReferenceKind.union,
    variants: types.map((type, index) => ({
      name: `Variant${String(index)}`,
      type,
      discriminatorValue: null,
      reference: null,
      deprecation: null,
      excludedTargets: [],
      namingOverrides: [],
    })),
    discriminatorProperty: null,
    isExclusive: false,
    isNullable: false,
    namingOverrides: [],
  };
}

/** The required whole-body params field `body`, of this type. */
function bodyField(type: IParameterModel['type']): IParameterModel {
  return {
    ...accountId,
    wireName: 'body',
    name: 'body',
    specPointer: '/paths/~1a/put/requestBody',
    location: ParameterLocation.body,
    type,
  };
}

/** The spreadable body: an `anyOf` of two plain objects. */
const spreadable = anyOf(objectVariant('domain'), objectVariant('url'));

describe('isWholeBodySpread (CF-M2c 2)', () => {
  it('spreads an anyOf of plain objects beside a path field', () => {
    expect(isWholeBodySpread([accountId, bodyField(spreadable)], 'body', null)).toBe(true);
  });

  it('keeps a oneOf body one field: no spread oneOf was observed', () => {
    const oneOf = { ...spreadable, isExclusive: true };

    expect(isWholeBodySpread([accountId, bodyField(oneOf)], 'body', null)).toBe(false);
  });

  it('keeps a dual-mode method body one field: its params are split by the discriminator', () => {
    expect(
      isWholeBodySpread([accountId, bodyField(spreadable)], 'body', {
        paramDiscriminator: 'stream',
      }),
    ).toBe(false);
  });

  it('keeps a nullable union, and an optional body field, one field', () => {
    const nullable = { ...spreadable, isNullable: true };
    const optional = { ...bodyField(spreadable), isRequired: false };

    expect(isWholeBodySpread([accountId, bodyField(nullable)], 'body', null)).toBe(false);
    expect(isWholeBodySpread([accountId, optional], 'body', null)).toBe(false);
  });

  it('keeps a variant that is a model, composes one, or has extra keys one field', () => {
    const model: IModelTypeReference = {
      kind: TypeReferenceKind.model,
      name: 'V',
      isNullable: false,
      isEmptyObject: false,
    };
    const composed = { ...objectVariant('domain'), composedModels: [model] };
    const open = { ...objectVariant('domain'), additionalProperties: stringType };

    for (const variant of [model, composed, open]) {
      const union = anyOf(objectVariant('url'), variant);
      expect(isWholeBodySpread([accountId, bodyField(union)], 'body', null)).toBe(false);
    }
  });

  it('keeps a variant field named like another params field one field (a local clash)', () => {
    const union = anyOf(objectVariant('account_id'), objectVariant('url'));

    expect(isWholeBodySpread([accountId, bodyField(union)], 'body', null)).toBe(false);
  });

  it('keeps a body beside a query field one field', () => {
    const query = {
      ...accountId,
      wireName: 'dry_run',
      name: 'dry_run',
      location: ParameterLocation.query,
    };

    expect(isWholeBodySpread([accountId, query, bodyField(spreadable)], 'body', null)).toBe(false);
  });
});

describe('placeWholeBody (CF-M2c 1)', () => {
  /** The whole body as `BodyParameterService` builds it: positional. */
  const positionalBody = { ...bodyField(spreadable), isPositional: true };

  it('moves a JSON body beside a header field into the params object (UNCONFIRMED trigger)', () => {
    const header = {
      ...accountId,
      wireName: 'x-tenant',
      name: 'x-tenant',
      location: ParameterLocation.header,
    };

    expect(
      placeWholeBody([header, positionalBody], 'body', RequestEncoding.json, undefined).map(
        ({ wireName, isPositional }) => [wireName, isPositional],
      ),
    ).toEqual([
      ['x-tenant', false],
      ['body', false],
    ]);
  });

  it('keeps it positional beside only a positional path parameter', () => {
    const positionalPath = { ...accountId, isPositional: true };

    expect(
      placeWholeBody(
        [positionalPath, positionalBody],
        'body',
        RequestEncoding.json,
        undefined,
      ).find(({ wireName }) => wireName === 'body')?.isPositional,
    ).toBe(true);
  });

  it('keeps a body positional_params names positional', () => {
    expect(
      placeWholeBody([accountId, positionalBody], 'body', RequestEncoding.json, ['body']).find(
        ({ wireName }) => wireName === 'body',
      )?.isPositional,
    ).toBe(true);
  });
});
