import type { IStainlessConfig } from '@stainlex/config';
import { describe, expect, it } from 'vitest';

import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IArrayTypeReference } from '../interfaces/i-array-type-reference.js';
import type { ICasingModel } from '../interfaces/i-casing-model.js';
import type { IConfigKeyOrder } from '../interfaces/i-config-key-order.js';
import type { INestedNamingScope } from '../interfaces/i-nested-naming-scope.js';
import type { IObjectTypeReference } from '../interfaces/i-object-type-reference.js';
import type { IPrimitiveTypeReference } from '../interfaces/i-primitive-type-reference.js';
import type { IPropertyModel } from '../interfaces/i-property-model.js';
import { ModelNamingService } from './model-naming.service.js';
import { NestedTypeNamingService } from './nested-type-naming.service.js';
import { defaultCasing } from './type-reference.spec-support.js';

const modelNamingService = new ModelNamingService();
const nestedTypeNamingService = new NestedTypeNamingService(modelNamingService);

/** A plain string type. */
const text: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/**
 * Starts a nested naming scope that records each collision as `<path> -> <fallback>`.
 *
 * @param rootName - the named root type.
 * @param collisions - receives each collision.
 * @param reservedTypeNames - the names the writers reserve; none by default.
 * @returns the scope.
 */
function scopeOf(
  rootName: string,
  collisions: string[],
  reservedTypeNames: readonly string[] = [],
): INestedNamingScope {
  return {
    parentNames: [rootName],
    pathNames: [],
    isComponentRoot: false,
    casing: defaultCasing,
    reservedTypeNames,
    reportCollision: ({ parentNames, name, fallback, clash }): void => {
      collisions.push(`${[...parentNames, name].join('.')} -> ${fallback} (${clash})`);
    },
  };
}

/** A property's pointer and carried extensions, when neither matters to the test. */
const carriedNone: Pick<
  IPropertyModel,
  | 'specPointer'
  | 'paginationPurpose'
  | 'deprecation'
  | 'excludedTargets'
  | 'terraform'
  | 'cliDataAliases'
  | 'isReadOnly'
  | 'isWriteOnly'
  | 'example'
  | 'defaultValue'
> = {
  specPointer: '',
  isReadOnly: false,
  isWriteOnly: false,
  example: null,
  paginationPurpose: null,
  excludedTargets: [],
  deprecation: null,
  terraform: null,
  defaultValue: null,
  cliDataAliases: [],
};

/**
 * Builds an unnamed inline object.
 *
 * @param properties - its properties.
 * @returns the object, with no extra properties.
 */
function buildObject(properties: readonly IPropertyModel[]): IObjectTypeReference {
  return {
    namingOverrides: [],
    kind: TypeReferenceKind.object,
    properties,
    additionalProperties: null,
    isClosed: false,
    composedModels: [],
    unmergedTypes: [],
    objectConstraints: null,
    isNullable: false,
    nestedName: null,
    description: null,
    isEmptyObject: false,
    hasArraySuffix: false,
  };
}

/**
 * Reads a `custom_casings` map into the casing model, with the map's own key order.
 *
 * @param customCasings - the `custom_casings` section.
 * @returns the casing model.
 */
function buildCasing(customCasings: IStainlessConfig['custom_casings']): ICasingModel {
  const keyOrder: IConfigKeyOrder = {
    listChildNames: (parentTokens) =>
      parentTokens.join('.') === 'custom_casings' ? Object.keys(customCasings ?? {}) : [],
  };
  return modelNamingService.buildCasing(
    { organization: { name: 'acme' }, custom_casings: customCasings },
    keyOrder,
  );
}

describe('ModelNamingService', () => {
  it('resolveTitleName re-cases CustomerPOBox as CustomerPoBox and spaced titles as words (ruling M8)', () => {
    expect(modelNamingService.resolveTitleName('CustomerPOBox', defaultCasing)).toBe(
      'CustomerPoBox',
    );
    expect(modelNamingService.resolveTitleName('card payment', defaultCasing)).toBe('CardPayment');
    expect(modelNamingService.resolveTitleName('APIKeyAuth', defaultCasing)).toBe('APIKeyAuth');
  });

  it('resolveTitleName pins the UNCONFIRMED plural-initialism output: URLs is UrLs', () => {
    expect(modelNamingService.resolveTitleName('URLs', defaultCasing)).toBe('UrLs');
  });

  it("resolveParamsTypeName('Account','create') is AccountCreateParams", () => {
    expect(modelNamingService.resolveParamsTypeName('Account', 'create', defaultCasing)).toBe(
      'AccountCreateParams',
    );
  });

  it('resolveResponseTypeName names <Resource><Method>Response', () => {
    expect(modelNamingService.resolveResponseTypeName('Account', 'list', defaultCasing)).toBe(
      'AccountListResponse',
    );
  });

  it.each([
    ['account_holders', 'AccountHolder'],
    ['entities', 'Entity'],
    ['status', 'Status'],
    ['business', 'Business'],
    ['api_keys', 'APIKey'],
  ])('singularises the resource in its type prefix: %s is %s', (resourceName, expected) => {
    expect(modelNamingService.resolveTypePrefix([resourceName], false, false, defaultCasing)).toBe(
      expected,
    );
  });

  it('standalone_api keeps only the resource own name, and use_namespace_in_type_names keeps the ancestors', () => {
    const chain = ['messages', 'batches'];

    expect(modelNamingService.resolveTypePrefix(chain, true, true, defaultCasing)).toBe('Batch');
    expect(modelNamingService.resolveTypePrefix(chain, true, false, defaultCasing)).toBe('Batch');
    expect(modelNamingService.resolveTypePrefix(chain, false, false, defaultCasing)).toBe('Batch');
    expect(modelNamingService.resolveTypePrefix(chain, false, true, defaultCasing)).toBe(
      'MessageBatch',
    );
  });

  it.each([
    ['acme', 'Acme'],
    ['account', 'Account'],
    ['card_program', 'CardProgram'],
    ['acme-corp', 'AcmeCorp'],
    ['api_key', 'APIKey'],
  ])('resolveTypeName(%s) is %s', (configName, expected) => {
    expect(modelNamingService.resolveTypeName(configName, defaultCasing)).toBe(expected);
  });

  it('cases camelCase with the first word lower-case, an initialism included', () => {
    expect(modelNamingService.toCamelCase('account_id', defaultCasing)).toBe('accountID');
    expect(modelNamingService.toCamelCase('api_key', defaultCasing)).toBe('apiKey');
    expect(modelNamingService.toCapitalWords('api_key', defaultCasing)).toBe('API Key');
  });

  it('custom_casings in the casing form overrides one term in every casing', () => {
    const casing = buildCasing({ acme: { pascal: 'ACME', camel: 'acme', capital: 'ACME Corp' } });

    expect(modelNamingService.toPascalCase('acme_client', casing)).toBe('ACMEClient');
    expect(modelNamingService.toCamelCase('acme_client', casing)).toBe('acmeClient');
    expect(modelNamingService.toCamelCase('new_acme', casing)).toBe('newACME');
    expect(modelNamingService.toCapitalWords('acme_client', casing)).toBe('ACME Corp Client');
  });

  it('custom_casings initialism: false removes a default initialism, true adds one', () => {
    const casing = buildCasing({ id: { initialism: false }, pdf: { initialism: true } });

    expect(casing.initialisms).not.toContain('id');
    expect(casing.initialisms.at(-1)).toBe('pdf');
    expect(casing.overrides).toEqual([]);
    expect(modelNamingService.toPascalCase('url_pdf_source_id', casing)).toBe('URLPDFSourceId');
  });

  it('custom_casings singular and plural replace the singular rule for the plural word', () => {
    const casing = buildCasing({
      person: {
        singular: { snake: 'person', pascal: 'Person' },
        plural: { snake: 'people', camel: 'people' },
      },
    });

    expect(casing.overrides).toEqual([
      {
        word: 'person',
        snake: 'person',
        pascal: 'Person',
        capital: null,
        camel: null,
        singular: 'person',
        plural: 'people',
      },
      {
        word: 'people',
        snake: 'people',
        pascal: null,
        capital: null,
        camel: 'people',
        singular: null,
        plural: null,
      },
    ]);
    expect(modelNamingService.resolveTypePrefix(['people'], false, false, casing)).toBe('Person');
  });

  it('a multi-word custom_casings term is matched across words', () => {
    const casing = buildCasing({ fine_tune: { pascal: 'FineTune', camel: 'finetune' } });

    expect(modelNamingService.toPascalCase('fine_tune_job', casing)).toBe('FineTuneJob');
    expect(modelNamingService.toCamelCase('fine_tune_job', casing)).toBe('finetuneJob');
  });

  it('a plain-string custom_casings entry is the term in PascalCase and Capital Words (UNCONFIRMED, ruling T4a)', () => {
    const casing = buildCasing({ acme: 'ACME' });

    expect(modelNamingService.toPascalCase('acme_client', casing)).toBe('ACMEClient');
    expect(modelNamingService.toCamelCase('acme_client', casing)).toBe('acmeClient');
  });
  it('a multi-word term with no camel spelling is camelCased word by word', () => {
    const pascalOnly = buildCasing({ fine_tune: { pascal: 'FineTune' } });
    const plainString = buildCasing({ fine_tune: 'FineTune' });

    expect(modelNamingService.toCamelCase('fine_tune_job', pascalOnly)).toBe('fineTuneJob');
    expect(modelNamingService.toCamelCase('fine_tune_job', plainString)).toBe('fineTuneJob');
    expect(modelNamingService.toCapitalWords('fine_tune_job', pascalOnly)).toBe('Fine Tune Job');
  });

  it('names nested objects <Parent><Property>, an array item after the singular, and leaves a map unnamed', () => {
    const geo = buildObject([
      { wireName: 'lat', type: text, isRequired: true, description: null, ...carriedNone },
    ]);
    const address = buildObject([
      { wireName: 'geo', type: geo, isRequired: false, description: null, ...carriedNone },
    ]);
    const scopes: IArrayTypeReference = {
      namingOverrides: [],
      kind: TypeReferenceKind.array,
      items: address,
      minItems: null,
      maxItems: null,
      isNullable: false,
    };

    const collisions: string[] = [];
    const named = nestedTypeNamingService.nameNestedType(
      address,
      'billing_address',
      scopeOf('Params', collisions),
      [],
    );
    const items = nestedTypeNamingService.nameNestedType(
      scopes,
      'scopes',
      scopeOf('Response', collisions),
      [],
    );
    const map = nestedTypeNamingService.nameNestedType(
      { ...buildObject([]), additionalProperties: text },
      'labels',
      scopeOf('Params', collisions),
      [],
    );

    expect(named).toMatchObject({
      nestedName: { parentNames: ['Params'], name: 'BillingAddress' },
      properties: [
        { type: { nestedName: { parentNames: ['Params', 'BillingAddress'], name: 'Geo' } } },
      ],
    });
    expect(items).toMatchObject({
      items: { nestedName: { parentNames: ['Response'], name: 'Scope' } },
    });
    expect(map).toMatchObject({ nestedName: null });
  });

  it('gives a nested name a sibling already has the next free number, with a collision reported', () => {
    const scope = buildObject([
      { wireName: 'name', type: text, isRequired: true, description: null, ...carriedNone },
    ]);
    const scopes: IArrayTypeReference = {
      namingOverrides: [],
      kind: TypeReferenceKind.array,
      items: scope,
      minItems: null,
      maxItems: null,
      isNullable: false,
    };
    const collisions: string[] = [];

    const properties = nestedTypeNamingService.nameNestedProperties(
      [
        { wireName: 'scope', type: scope, isRequired: false, description: null, ...carriedNone },
        { wireName: 'scopes', type: scopes, isRequired: false, description: null, ...carriedNone },
      ],
      scopeOf('Params', collisions),
    );

    expect(properties.map(({ type }) => type)).toMatchObject([
      { nestedName: { name: 'Scope' } },
      { items: { nestedName: { name: 'Scope2' } } },
    ]);
    expect(collisions).toEqual(['Params.Scope -> Scope2 (a sibling)']);
  });

  it('gives a nested name an ancestor already has the next free number, so its path stays reachable', () => {
    const geo = buildObject([
      { wireName: 'lat', type: text, isRequired: true, description: null, ...carriedNone },
    ]);
    const address = buildObject([
      { wireName: 'geo', type: geo, isRequired: false, description: null, ...carriedNone },
    ]);
    const collisions: string[] = [];

    const [property] = nestedTypeNamingService.nameNestedProperties(
      [
        {
          wireName: 'address',
          type: address,
          isRequired: false,
          description: null,
          ...carriedNone,
        },
      ],
      scopeOf('Address', collisions),
    );

    expect(property?.type).toMatchObject({
      nestedName: { parentNames: ['Address'], name: 'Address2' },
      properties: [{ type: { nestedName: { parentNames: ['Address', 'Address2'], name: 'Geo' } } }],
    });
    expect(collisions).toEqual(['Address.Address -> Address2 (an ancestor)']);
  });

  it("gives a nested name a writer's reserved name the next free number, whatever the name is", () => {
    const widget = buildObject([
      { wireName: 'name', type: text, isRequired: true, description: null, ...carriedNone },
    ]);
    const properties = [
      { wireName: 'widget', type: widget, isRequired: false, description: null, ...carriedNone },
      { wireName: 'record', type: widget, isRequired: false, description: null, ...carriedNone },
    ];
    const reserved: string[] = [];
    const unreserved: string[] = [];

    const reservedNames = nestedTypeNamingService
      .nameNestedProperties(properties, scopeOf('Params', reserved, ['Widget']))
      .map(({ type }) => (type.kind === TypeReferenceKind.object ? type.nestedName?.name : null));
    const unreservedNames = nestedTypeNamingService
      .nameNestedProperties(properties, scopeOf('Params', unreserved))
      .map(({ type }) => (type.kind === TypeReferenceKind.object ? type.nestedName?.name : null));

    expect(reservedNames).toEqual(['Widget2', 'Record']);
    expect(reserved).toEqual([
      'Params.Widget -> Widget2 (Widget, a type name a target writer reserves)',
    ]);
    expect(unreservedNames).toEqual(['Widget', 'Record']);
    expect(unreserved).toEqual([]);
  });

  it('gives a property record, which cases to Record, Record2 when the writer reserves Record', () => {
    const labels = buildObject([
      { wireName: 'name', type: text, isRequired: true, description: null, ...carriedNone },
    ]);
    const collisions: string[] = [];

    const [property] = nestedTypeNamingService.nameNestedProperties(
      [{ wireName: 'record', type: labels, isRequired: false, description: null, ...carriedNone }],
      scopeOf('Params', collisions, ['Array', 'Record']),
    );

    expect(property?.type).toMatchObject({ nestedName: { name: 'Record2' } });
    expect(collisions).toEqual([
      'Params.Record -> Record2 (Record, a type name a target writer reserves)',
    ]);
  });
});

describe('ModelNamingService model links (T31-a, UNCONFIRMED nested form)', () => {
  it.each([
    [['accounts'], 'card', 'accounts.card'],
    [['$shared'], 'address', '$shared.address'],
    [['accounts', 'cards'], 'card', 'accounts.cards.card'],
  ])('round-trips %j and %s through formatModelLink and parseModelLink', (path, name, link) => {
    const written = modelNamingService.formatModelLink(path, name);

    expect(written).toBe(link);
    expect(modelNamingService.parseModelLink(written)).toEqual({
      resourcePath: path,
      configName: name,
    });
  });

  it.each(['card', 'accounts.', '.card', 'accounts..card', 'accounts .card', ''])(
    'parses %j as no model link, so a model with no resource never round-trips',
    (link) => {
      expect(modelNamingService.parseModelLink(link)).toBeNull();
    },
  );
});
