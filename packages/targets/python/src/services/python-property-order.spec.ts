import {
  type IModelDefinition,
  type IPropertyModel,
  type ISdkModel,
  ModelWireUse,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import { applySchemaPropertyOrder } from '../constants/schema-property-order.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import {
  createTestTypesServices,
  formatTypeModule,
  withPythonPackage,
} from './python-fixture.spec-support.js';

const { modelFileService } = createTestTypesServices();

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
    modelFileService.buildModelModule(item, modelsByName, model.casing, PythonTypeSide.model),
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
