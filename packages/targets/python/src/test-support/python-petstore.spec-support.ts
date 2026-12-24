import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';

import { buildFixtureModel } from '../../test/fixture-model.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import {
  createTestResourceFileService,
  createTestTypesServices,
  formatPythonSource,
  formatTypeModule,
  withPythonPackage,
} from '../services/python-fixture.spec-support.js';

/** The Petstore fixture: a Swagger 2 spec converted to OpenAPI 3, and the config binding its JSON operations. */
const petstoreDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/openapi/petstore-swagger2/', import.meta.url),
);

/** The Petstore v3 fixture, the gate's input (task 1373): its own spec and config. */
const petstoreV3Directory = fileURLToPath(
  new URL('../../../../../test/fixtures/openapi/petstore-v3/', import.meta.url),
);

const resourceFileService = createTestResourceFileService();
const { modelFileService, paramsFileService, pythonLayoutService } = createTestTypesServices();

/**
 * Builds the Petstore's SDK model through the real pipeline with Python enabled.
 *
 * @returns the model, its Python package named `petstore`.
 */
export async function buildPetstoreModel(): Promise<ISdkModel> {
  return withPythonPackage(
    await buildFixtureModel(petstoreDirectory, ['python'], 'openapi3.yaml'),
    'petstore',
  );
}

/**
 * Builds the Petstore v3 SDK model through the real pipeline with Python enabled (M18 tasks 1432
 * and 1433).
 *
 * @returns the model, its Python package named `petstore`.
 */
export async function buildPetstoreV3Model(): Promise<ISdkModel> {
  return withPythonPackage(
    await buildFixtureModel(petstoreV3Directory, ['python'], 'openapi.json'),
    'petstore',
  );
}

/**
 * Leaves out the Petstore methods Python refuses since task 1433: each sends a positional JSON array
 * body (`users.create_with_array`, `users.create_with_list`), which no pinned Python SDK has, so a
 * spec that writes the whole SDK writes the rest.
 *
 * @param model - a Petstore SDK model.
 * @returns the model without those methods.
 */
export function withoutPositionalJsonBodies(model: ISdkModel): ISdkModel {
  const refused = ['create_with_array', 'create_with_list'];
  return {
    ...model,
    resources: model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.filter(({ name }) => !refused.includes(name)),
    })),
  };
}

/**
 * Finds a written resource by its client path, its methods reduced to one.
 *
 * @param model - the SDK model.
 * @param resourceName - the resource's name from the client, such as `pets`.
 * @param methodName - the one method kept.
 * @returns where the resource is written.
 */
export function requirePetstoreResource(
  model: ISdkModel,
  resourceName: string,
  methodName: string,
): IPythonResourceLocation {
  const location = pythonLayoutService
    .listWrittenResources(model)
    .find((candidate) => candidate.names.join('.') === resourceName);
  if (location === undefined) {
    throw new Error(`no resource ${resourceName}`);
  }
  const methods = location.resource.methods.filter(({ name }) => name === methodName);
  return { ...location, resource: { ...location.resource, methods } };
}

/**
 * Writes a resource module as Python and formats it.
 *
 * @param model - the SDK model.
 * @param location - the resource, its methods reduced.
 * @returns the formatted module.
 */
export async function writePetstoreResource(
  model: ISdkModel,
  location: IPythonResourceLocation,
): Promise<string> {
  return formatPythonSource(
    resourceFileService.buildResourceFile(model, location, modelFileService.mapModelsByName(model)),
  );
}

/**
 * Writes the params module of a reduced resource's one method as Python and formats it.
 *
 * @param model - the SDK model.
 * @param location - the resource, reduced to one method.
 * @returns the formatted module.
 */
export async function writePetstoreParams(
  model: ISdkModel,
  location: IPythonResourceLocation,
): Promise<string> {
  const [method] = location.resource.methods;
  if (method === undefined) {
    throw new Error(`resource ${location.names.join('.')} has no such method`);
  }
  return formatTypeModule(
    paramsFileService.buildParamsModule(method, location.typesDirectory, {
      modelsByName: modelFileService.mapModelsByName(model),
      casing: model.casing,
      sortsRequestFields: true,
    }),
  );
}
