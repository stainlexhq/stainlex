import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IPropertyModel } from '../interfaces/i-property-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { createSdkModelModule } from '../sdk-model.module.js';
import { orderSchemaFields } from './schema-property-order.constant.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/sdk-model/property-order/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);

/**
 * Builds the property-order fixture's SDK model through the real pipeline.
 *
 * @param configFile - `stainless.yml` (sorted) or `unsorted.stainless.yml` (`false`).
 * @returns the SDK model.
 */
async function buildPropertyOrder(configFile: string): Promise<ISdkModel> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureDirectory, configFile),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureDirectory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error(`the property-order fixture did not load with ${configFile}`);
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: [], generatedTargets: [] },
      reservedTypeNames: [],
    },
    collector,
  );
}

/** The wire names of a declared model's properties, in model order. */
function listModelFields(model: ISdkModel, name: string): string[] {
  const definition = model.models.find((candidate) => candidate.name === name);
  if (definition === undefined) {
    throw new Error(`the fixture declares ${name}`);
  }
  return definition.properties.map(({ wireName }) => wireName);
}

/** The fixture's one method, `instances.create`. */
function requireCreate(model: ISdkModel): IMethodModel {
  const method = model.resources[0]?.methods[0];
  if (method === undefined) {
    throw new Error('the fixture has instances.create');
  }
  return method;
}

/** The wire names of `Instance.gpu`'s inline object, in model order. */
function listGpuFields(model: ISdkModel): string[] {
  const gpu = model.models
    .find(({ name }) => name === 'Instance')
    ?.properties.find(({ wireName }) => wireName === 'gpu');
  if (gpu?.type.kind !== TypeReferenceKind.object) {
    throw new Error('Instance.gpu is an inline object');
  }
  return gpu.type.properties.map(({ wireName }) => wireName);
}

/** A field with only what the rule reads. */
const toField = (
  wireName: string,
  isRequired: boolean,
): Pick<IPropertyModel, 'wireName' | 'isRequired'> => ({
  wireName,
  isRequired,
});

describe('orderSchemaFields: the field order of every target (F7, M18 tasks 1329 and 1368)', () => {
  const fields = [
    toField('name', true),
    toField('token', true),
    toField('created', true),
    toField('id', true),
    toField('zeta', false),
    toField('alpha', false),
    toField('id_prefix', false),
  ];

  it('puts the required fields first, id then token leading, then the optional ones, each by wire name (hypeman-ts instances.ts:743-769, lithic-go account.go:129-149)', () => {
    expect(orderSchemaFields(fields, true).map(({ wireName }) => wireName)).toEqual([
      'id',
      'token',
      'created',
      'name',
      'alpha',
      'id_prefix',
      'zeta',
    ]);
  });

  it('keeps the order given when not sorted (settings.sort_schema_properties: false)', () => {
    expect(orderSchemaFields(fields, false)).toEqual(fields);
  });
});

describe('the SDK model carries the order (M18 task 1368)', () => {
  it('sorts the declared models, their inline objects and the params by default', async () => {
    const model = await buildPropertyOrder('stainless.yml');

    expect(model.sortsSchemaProperties).toBe(true);
    expect(listModelFields(model, 'VolumeMount')).toEqual([
      'mount_path',
      'volume_id',
      'overlay',
      'overlay_size',
      'readonly',
    ]);
    expect(listModelFields(model, 'Instance')).toEqual([
      'id',
      'created_at',
      'name',
      'gpu',
      'tags',
      'volumes',
    ]);
    expect(listGpuFields(model)).toEqual(['mdev_uuid', 'profile']);
    // One location block at a time, the header after the body (re-rule R32).
    expect(requireCreate(model).parameters.map(({ wireName }) => wireName)).toEqual([
      'image',
      'name',
      'cmd',
      'vcpus',
      'Idempotency-Key',
    ]);
  });

  it('keeps spec order under settings.sort_schema_properties: false', async () => {
    const model = await buildPropertyOrder('unsorted.stainless.yml');

    expect(model.sortsSchemaProperties).toBe(false);
    expect(listModelFields(model, 'VolumeMount')).toEqual([
      'volume_id',
      'mount_path',
      'readonly',
      'overlay',
      'overlay_size',
    ]);
    expect(listGpuFields(model)).toEqual(['profile', 'mdev_uuid']);
    expect(requireCreate(model).parameters.map(({ wireName }) => wireName)).toEqual([
      'Idempotency-Key',
      'name',
      'image',
      'vcpus',
      'cmd',
    ]);
  });
});
