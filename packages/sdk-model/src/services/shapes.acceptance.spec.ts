import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IPropertyModel } from '../interfaces/i-property-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import { createSdkModelModule } from '../sdk-model.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/sdk-model/shapes/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);

interface IShapesBuild {
  model: ISdkModel;
  diagnostics: readonly IDiagnostic[];
}

/**
 * Builds the SDK model of the shapes fixture through the real pipeline, with its editions resolved.
 *
 * @param configFile - the config under the fixture directory to build with.
 * @returns the model and the findings of the SDK-model build alone.
 */
async function buildShapes(configFile = 'stainless.yml'): Promise<IShapesBuild> {
  const loadCollector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureDirectory, configFile),
    loadCollector,
  );
  const config = configModule.configValidationService.validate(configDocument, loadCollector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureDirectory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    loadCollector,
  );
  if (config === null || spec === null) {
    throw new Error(`the shapes fixture did not load with ${configFile}`);
  }
  const editions = configModule.editionService.resolve(
    config,
    loadCollector,
    configDocument.positions,
  );
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const model = sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions,
      extensionScanTargets: { enabledTargets: [], generatedTargets: [] },
      reservedTypeNames: [],
    },
    collector,
  );
  return { model, diagnostics: collector.list() };
}

/**
 * Lists the properties of a resource's `retrieve` response, which the fixture leaves undeclared.
 *
 * @param model - the built model.
 * @param resourceName - the resource, for example `payments`.
 * @returns the response object's properties.
 */
function listResponseProperties(model: ISdkModel, resourceName: string): readonly IPropertyModel[] {
  const responseType = model.resources.find((resource) => resource.name === resourceName)
    ?.methods[0]?.responseType;
  if (responseType?.kind !== TypeReferenceKind.object) {
    throw new Error(`${resourceName}.retrieve does not return an inline object`);
  }
  return responseType.properties;
}

/**
 * Finds one property's type.
 *
 * @param properties - the properties to search.
 * @param wireName - the property's wire name.
 * @returns its type.
 */
function typeOf(properties: readonly IPropertyModel[], wireName: string): TypeReference {
  const property = properties.find((candidate) => candidate.wireName === wireName);
  if (property === undefined) {
    throw new Error(`no property ${wireName}`);
  }
  return property.type;
}

/**
 * Names the variants of the payment's `method` union.
 *
 * @param model - the built model.
 * @returns the variant names, in `oneOf` order.
 */
function listPaymentMethodVariantNames(model: ISdkModel): readonly string[] {
  const method = typeOf(listResponseProperties(model, 'payments'), 'method');
  if (method.kind !== TypeReferenceKind.union) {
    throw new Error('method is not a union');
  }
  return method.variants.map((variant) => variant.name);
}

describe('enums, unions, composition and value constraints (F7)', () => {
  it('f7-acceptance-4: title Card and title Bank name the variants Card and Bank under 2026-02-23, the ref names under prefer_title_over_refnames: false', async () => {
    const titleNamed = await buildShapes();
    const refNamed = await buildShapes('ref-names.stainless.yml');
    const settingsRefNamed = await buildShapes('settings-ref-names.stainless.yml');

    expect(listPaymentMethodVariantNames(titleNamed.model)).toEqual(['Card', 'Bank']);
    expect(listPaymentMethodVariantNames(refNamed.model)).toEqual(['CardPayment', 'BankPayment']);
    expect(listPaymentMethodVariantNames(settingsRefNamed.model)).toEqual([
      'CardPayment',
      'BankPayment',
    ]);
  });

  it('the union keeps its discriminator and each variant its type and discriminator value', async () => {
    const { model } = await buildShapes();

    const method = typeOf(listResponseProperties(model, 'payments'), 'method');

    expect(method).toMatchObject({
      kind: TypeReferenceKind.union,
      discriminatorProperty: 'type',
      isNullable: false,
      variants: [
        { name: 'Card', discriminatorValue: 'card', type: { kind: TypeReferenceKind.object } },
        { name: 'Bank', discriminatorValue: 'bank', type: { kind: TypeReferenceKind.object } },
      ],
    });
  });

  it('enum [a, b, null] is a nullable enum of a and b', async () => {
    const { model } = await buildShapes();

    expect(typeOf(listResponseProperties(model, 'payments'), 'status')).toEqual({
      kind: TypeReferenceKind.enum,
      primitive: PrimitiveKind.string,
      isNullable: true,
      isNominal: false,
      members: [
        { value: 'active', name: null, description: null, deprecation: null },
        { value: 'closed', name: null, description: null, deprecation: null },
      ],
      namingOverrides: [],
    });
  });

  it('allOf beside properties keeps both sets', async () => {
    const { model } = await buildShapes();

    const properties = listResponseProperties(model, 'payments');

    expect(properties.map(({ wireName, isRequired }) => [wireName, isRequired])).toEqual([
      ['id', true],
      ['created_at', true],
      ['method', true],
      ['amount', false],
      ['status', false],
      ['tags', false],
    ]);
  });

  it('a recursive inline schema is Schema/RecursiveMustBeModel', async () => {
    const { model, diagnostics } = await buildShapes();

    const recursive = diagnostics.filter(({ code }) => code === 'Schema/RecursiveMustBeModel');

    expect(recursive).toHaveLength(1);
    expect(recursive[0]).toMatchObject({
      severity: DiagnosticSeverity.error,
      location: { spec: { file: expect.stringMatching(/openapi\.yml$/) as string } },
    });
    expect(typeOf(listResponseProperties(model, 'trees'), 'children')).toMatchObject({
      kind: TypeReferenceKind.array,
      items: { kind: TypeReferenceKind.primitive, primitive: PrimitiveKind.unknown },
    });
  });

  it('pattern, minimum, minItems reach the model', async () => {
    const { model } = await buildShapes();

    const properties = listResponseProperties(model, 'payments');

    expect(typeOf(properties, 'id')).toEqual({
      kind: TypeReferenceKind.primitive,
      primitive: PrimitiveKind.string,
      format: null,
      constraints: {
        minimum: null,
        maximum: null,
        isMinimumExclusive: false,
        isMaximumExclusive: false,
        minLength: 5,
        maxLength: 40,
        pattern: '^pay_[a-z0-9]+$',
      },
      isNullable: false,
      isRecursionCut: false,
    });
    expect(typeOf(properties, 'amount')).toMatchObject({
      constraints: { minimum: 1, maximum: 1000000, isMaximumExclusive: true, pattern: null },
    });
    expect(typeOf(properties, 'tags')).toMatchObject({
      kind: TypeReferenceKind.array,
      minItems: 1,
      maxItems: 3,
    });
    expect(typeOf(properties, 'created_at')).toMatchObject({
      format: 'date-time',
      constraints: null,
    });
  });

  it('a 3.1 const is a constant and anyOf [X, null] is X made nullable, never a union', async () => {
    const { model } = await buildShapes('model-info.stainless.yml');

    const modelInfo = model.models.find(({ name }) => name === 'ModelInfo');

    expect(modelInfo?.properties.map(({ wireName, type }) => [wireName, type])).toEqual([
      [
        'id',
        {
          kind: TypeReferenceKind.primitive,
          primitive: PrimitiveKind.string,
          format: null,
          constraints: null,
          isNullable: false,
          isRecursionCut: false,
        },
      ],
      [
        'capabilities',
        {
          kind: TypeReferenceKind.model,
          name: 'ModelCapabilities',
          isNullable: true,
          isEmptyObject: false,
        },
      ],
      [
        'type',
        {
          kind: TypeReferenceKind.constant,
          value: 'model',
          isNullable: false,
          isNominal: false,
          isAutoFilled: false,
        },
      ],
    ]);
  });

  it('a declared model whose schema is a union keeps the union as its non-object type', async () => {
    const { model } = await buildShapes('declared-union.stainless.yml');

    expect(model.models.find(({ name }) => name === 'PaymentMethod')).toMatchObject({
      properties: [],
      nonObjectType: { kind: TypeReferenceKind.union },
    });
  });

  it('a request body with properties beside a oneOf is one positional body parameter, sent whole', async () => {
    const { model } = await buildShapes('body-union.stainless.yml');

    const create = model.resources[0]?.methods[0];

    expect(create).toMatchObject({
      bodyParameterName: 'body',
      paramsTypeName: null,
      unmodelledShapes: [],
    });
    expect(create?.parameters).toEqual([
      expect.objectContaining({
        wireName: 'body',
        location: ParameterLocation.body,
        isPositional: true,
      }),
    ]);
    expect(create?.parameters[0]?.type.kind).toBe(TypeReferenceKind.object);
  });
});
