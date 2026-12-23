import {
  type IModelDefinition,
  type IPropertyModel,
  type ISdkModel,
  ModelWireUse,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import {
  applySchemaPropertyOrder,
  sortsSchemaProperties,
} from '../constants/schema-property-order.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import { isaacusSurface } from '../test-support/python-surface-fixtures.spec-support.js';
import { buildSurfaceModel, readPinnedFile } from '../test-support/python-surface.spec-support.js';
import {
  createTestResourceFileService,
  createTestTypesServices,
  formatPythonSource,
  formatTypeModule,
  withPythonPackage,
} from './python-fixture.spec-support.js';

const { modelFileService, paramsFileService, pythonLayoutService } = createTestTypesServices();
const resourceFileService = createTestResourceFileService();

/** A field line of a class, `    name:`, whose name it captures. */
const fieldLinePattern = /^ {4}(\w+):/gm;

/**
 * Builds the serialisation fixture's `Item` with four properties in spec order: a required `name`,
 * a required `id`, then the optional `zeta` and `alpha`.
 *
 * @param model - the fixture's SDK model.
 * @returns the model holding that `Item` alone.
 */
function withUnorderedItem(model: ISdkModel): ISdkModel {
  const item = model.models.find(({ name }) => name === 'Item');
  const [template] = item?.properties ?? [];
  if (item === undefined || template === undefined) {
    throw new Error('the fixture declares Item with a property');
  }
  const toProperty = (wireName: string, isRequired: boolean): IPropertyModel => ({
    ...template,
    wireName,
    isRequired,
    description: null,
  });
  const unordered: IModelDefinition = {
    ...item,
    wireUse: ModelWireUse.response,
    properties: [
      toProperty('name', true),
      toProperty('id', true),
      toProperty('zeta', false),
      toProperty('alpha', false),
    ],
  };
  return { ...model, models: [unordered] };
}

/**
 * Writes the `Item` model's class and lists its fields in order.
 *
 * @param model - the SDK model holding `Item`.
 * @returns the field names, in written order.
 */
async function listItemFields(model: ISdkModel): Promise<string[]> {
  const modelsByName = modelFileService.mapModelsByName(model);
  const item = modelsByName.get('Item');
  if (item === undefined) {
    throw new Error('Item is written');
  }
  const text = await formatTypeModule(
    modelFileService.buildModelModule(
      item,
      { modelsByName, casing: model.casing, sortsRequestFields: true },
      PythonTypeSide.model,
    ),
  );
  return [...text.matchAll(/^ {4}(\w+):/gm)].map(([, name]) => name ?? '');
}

describe('a model orders its fields as Stainless does (task 1329)', () => {
  let model: ISdkModel;

  beforeAll(async () => {
    model = withUnorderedItem(
      withPythonPackage(await buildConformanceFixtureModel('serialisation-plain'), 'acme'),
    );
  });

  it('writes the required fields first, id first and then alphabetically, then the optional ones alphabetically (H types/workspace.py:11-18, types/deriver_status.py:10-40@9be4f05)', async () => {
    expect(await listItemFields(applySchemaPropertyOrder(model))).toEqual([
      'id',
      'name',
      'alpha',
      'zeta',
    ]);
  });

  it('keeps spec order within each group under settings.sort_schema_properties: false, as isaacus does (I types/embedding_response.py:10-17@12b6674)', async () => {
    const pythonTarget = model.pythonTarget;
    if (pythonTarget === null) {
      throw new Error('the fixture model has a Python target');
    }
    const unsorted = { ...model, pythonTarget: { ...pythonTarget, sortsSchemaProperties: false } };

    expect(await listItemFields(applySchemaPropertyOrder(unsorted))).toEqual([
      'name',
      'id',
      'zeta',
      'alpha',
    ]);
  });
});

describe('a params class and its method keep spec order under settings.sort_schema_properties: false (task 1324 follow-up)', () => {
  let isaacus: ISdkModel;

  beforeAll(async () => {
    isaacus = await buildSurfaceModel(isaacusSurface, false);
  });

  /**
   * Finds isaacus's `rerankings` resource.
   *
   * @returns where the resource is written.
   */
  function requireRerankings(): IPythonResourceLocation {
    const location = pythonLayoutService
      .listWrittenResources(isaacus)
      .find(({ names }) => names.join('.') === 'rerankings');
    if (location === undefined) {
      throw new Error('isaacus writes rerankings');
    }
    return location;
  }

  it("isaacus-python-12b6674c: writes rerankings.create's keyword arguments in spec order (I resources/rerankings.py:47-56@12b6674)", async () => {
    const location = requireRerankings();
    const file = resourceFileService.buildResourceFile(
      isaacus,
      location,
      modelFileService.mapModelsByName(isaacus),
    );
    const written = (await formatPythonSource(file)).split('\n');
    const start = written.indexOf('    def create(');
    const pinned = readPinnedFile(isaacusSurface, 'resources/rerankings.py').split('\n');

    expect(written.slice(start, start + 10)).toEqual(pinned.slice(46, 56));
  });

  it("isaacus-python-12b6674c: writes RerankingCreateParams's fields in spec order, and sorts them by default (I types/reranking_create_params.py:13-65@12b6674)", async () => {
    const location = requireRerankings();
    const method = location.resource.methods.find(({ name }) => name === 'create');
    if (method === undefined) {
      throw new Error('isaacus writes rerankings.create');
    }
    const modelsByName = modelFileService.mapModelsByName(isaacus);
    const listRootFields = async (sortsRequestFields: boolean): Promise<string[]> => {
      const text = await formatTypeModule(
        paramsFileService.buildParamsModule(method, location.typesDirectory, {
          modelsByName,
          casing: isaacus.casing,
          sortsRequestFields,
        }),
      );
      const root = text.slice(
        text.indexOf('class RerankingCreateParams'),
        text.indexOf('class ChunkingOptions'),
      );
      return [...root.matchAll(fieldLinePattern)].map(([, name]) => name ?? '');
    };
    const pinned = readPinnedFile(isaacusSurface, 'types/reranking_create_params.py')
      .split('\n')
      .slice(12, 65)
      .join('\n');

    expect(sortsSchemaProperties(isaacus)).toBe(false);
    expect(await listRootFields(false)).toEqual(
      [...pinned.matchAll(fieldLinePattern)].map(([, name]) => name ?? ''),
    );
    expect(await listRootFields(true)).toEqual([
      'model',
      'query',
      'texts',
      'chunking_options',
      'is_iql',
      'scoring_method',
      'top_n',
    ]);
  });
});
