import {
  type IMethodModel,
  type IParameterModel,
  type IPropertyModel,
  type ISdkModel,
  type IUnionVariantModel,
  PrimitiveKind,
  type TypeReference,
  ModelWireUse,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import { oneBusAwaySurface } from '../test-support/python-surface-fixtures.spec-support.js';
import { buildSurfaceModel, readPinnedFile } from '../test-support/python-surface.spec-support.js';
import {
  createTestPythonModule,
  createTestResourceFileService,
  createTestTypesServices,
  formatPythonSource,
  formatTypeModule,
  withPythonPackage,
} from './python-fixture.spec-support.js';

const resourceFileService = createTestResourceFileService();
const { modelFileService, paramsFileService, pythonLayoutService } = createTestTypesServices();

/**
 * Reads lines of a pinned O file, trimmed.
 *
 * @param path - the file below `src/onebusaway/`.
 * @param lines - the 1-based line numbers.
 * @returns the lines.
 */
function readPinnedLines(path: string, lines: readonly number[]): string[] {
  const pinned = readPinnedFile(oneBusAwaySurface, path).split('\n');
  return lines.map((line) => pinned[line - 1]?.trim() ?? '');
}

/**
 * Finds a written resource of a model by its config name.
 *
 * @param model - the SDK model.
 * @param name - the resource's config name.
 * @returns where the resource is written.
 */
function requireLocation(model: ISdkModel, name: string): IPythonResourceLocation {
  const location = pythonLayoutService
    .listWrittenResources(model)
    .find(({ resource }) => resource.name === name);
  if (location === undefined) {
    throw new Error(`no resource ${name}`);
  }
  return location;
}

/**
 * Finds the first method of a written resource.
 *
 * @param model - the SDK model.
 * @param name - the resource's config name.
 * @returns the method.
 */
function requireMethod(model: ISdkModel, name: string): IMethodModel {
  const [method] = requireLocation(model, name).resource.methods;
  if (method === undefined) {
    throw new Error(`resource ${name} has no method`);
  }
  return method;
}

/**
 * Finds a method's parameter by its wire name.
 *
 * @param method - the method.
 * @param wireName - the parameter's wire name.
 * @returns the parameter.
 */
function requireParameter(method: IMethodModel, wireName: string): IParameterModel {
  const parameter = method.parameters.find((candidate) => candidate.wireName === wireName);
  if (parameter === undefined) {
    throw new Error(`${method.name} has no parameter ${wireName}`);
  }
  return parameter;
}

/**
 * Reads the first property of O's `ResponseWrapper`, a template for a property of another type.
 *
 * @param model - the O SDK model.
 * @returns the property.
 */
function requireTextProperty(model: ISdkModel): IPropertyModel {
  const [text] = modelFileService.mapModelsByName(model).get('ResponseWrapper')?.properties ?? [];
  if (text === undefined) {
    throw new Error('O declares ResponseWrapper with properties');
  }
  return text;
}

/**
 * Builds a type holding a date below the top level: an inline object with a `day` date, a map of
 * dates, or a union of a date and an integer.
 *
 * @param shape - which holder.
 * @param dateType - the date type.
 * @param template - a property, the template of the inline object's `day`.
 * @returns the holder type.
 */
function toDateHolderType(
  shape: string,
  dateType: TypeReference,
  template: IPropertyModel,
): TypeReference {
  if (shape === 'a union') {
    const toVariant = (name: string, type: TypeReference): IUnionVariantModel => ({
      name,
      type,
      discriminatorValue: null,
      reference: null,
      deprecation: null,
      excludedTargets: [],
      namingOverrides: [],
    });
    return {
      kind: TypeReferenceKind.union,
      variants: [
        toVariant('date', dateType),
        toVariant('count', {
          kind: TypeReferenceKind.primitive,
          primitive: PrimitiveKind.integer,
          format: null,
          constraints: null,
          isNullable: false,
          isRecursionCut: false,
        }),
      ],
      discriminatorProperty: null,
      isExclusive: false,
      isNullable: false,
      namingOverrides: [],
    };
  }
  const isMap = shape === 'a map';
  const day = { ...template, wireName: 'day', type: dateType };
  return {
    kind: TypeReferenceKind.object,
    properties: isMap ? [] : [day],
    additionalProperties: isMap ? dateType : null,
    isClosed: false,
    composedModels: [],
    unmergedTypes: [],
    objectConstraints: null,
    isNullable: false,
    description: null,
    isEmptyObject: false,
    nestedName: {
      parentNames: ['ScheduleForStopRetrieveParams'],
      name: 'date',
      pathNames: ['date'],
      isComponentRoot: false,
    },
    hasArraySuffix: false,
    namingOverrides: [],
  };
}

/**
 * Describes why writing something is refused.
 *
 * @param write - writes it.
 * @returns the refusal's reason, or `written`.
 */
function describeRefusal(write: () => unknown): string {
  try {
    write();
    return 'written';
  } catch (error) {
    return error instanceof UnwritableSdkModelException ? error.reason : String(error);
  }
}

describe('date-format parameters, as O writes them (M5a task 477)', () => {
  let oneBusAway: ISdkModel;

  beforeAll(async () => {
    oneBusAway = await buildSurfaceModel(oneBusAwaySurface, false);
  });

  it.each(['schedule_for_stop', 'schedule_for_route'])(
    'types the %s params field as a string or a datetime.date sent in ISO 8601, importing the datetime module (O types/schedule_for_stop_retrieve_params.py:5-9,15@b90fe1f)',
    async (name) => {
      const module = paramsFileService.buildParamsModule(
        requireMethod(oneBusAway, name),
        ['types'],
        {
          modelsByName: modelFileService.mapModelsByName(oneBusAway),
          casing: oneBusAway.casing,
          sortsRequestFields: true,
        },
      );
      const written = (await formatTypeModule(module)).split('\n').map((line) => line.trim());

      expect(written).toEqual(
        expect.arrayContaining(
          readPinnedLines(`types/${name}_retrieve_params.py`, [5, 6, 7, 9, 15]),
        ),
      );
    },
  );

  it.each(['schedule_for_stop', 'schedule_for_route'])(
    'types the %s argument as a string or a date, importing date from datetime (O resources/schedule_for_stop.py:5-6,51@b90fe1f)',
    async (name) => {
      const file = resourceFileService.buildResourceFile(
        oneBusAway,
        requireLocation(oneBusAway, name),
        modelFileService.mapModelsByName(oneBusAway),
      );
      const written = (await formatPythonSource(file)).split('\n').map((line) => line.trim());

      expect(written).toEqual(
        expect.arrayContaining(readPinnedLines(`resources/${name}.py`, [5, 6, 51])),
      );
    },
  );

  it('writes a date in the params twin of a declared model, as in a params type (UNCONFIRMED: no pinned SDK shows a date in a model)', async () => {
    const method = requireMethod(oneBusAway, 'schedule_for_stop');
    const date = requireParameter(method, 'date');
    const modelsByName = modelFileService.mapModelsByName(oneBusAway);
    const wrapper = modelsByName.get('ResponseWrapper');
    const [text] = wrapper?.properties ?? [];
    if (wrapper === undefined || text === undefined) {
      throw new Error('O declares ResponseWrapper with properties');
    }
    const dated = {
      ...wrapper,
      wireUse: ModelWireUse.request,
      properties: [{ ...text, wireName: 'date', type: date.type }],
    };
    const written = await formatTypeModule(
      modelFileService.buildModelModule(
        dated,
        { modelsByName, casing: oneBusAway.casing, sortsRequestFields: true },
        PythonTypeSide.params,
      ),
    );

    expect(written).toContain('import datetime\n');
    expect(written).toContain(
      'Annotated[Union[str, datetime.date], PropertyInfo(format="iso8601")]',
    );
  });

  it.each([
    ['writes', 'an inline object', 'written'],
    ['refuses', 'a map', 'a string of the date format'],
    ['refuses', 'a union', 'a string of the date format'],
  ])(
    '%s a date inside %s param, in the params module and the signature (UNCONFIRMED: no pinned SDK shows a date below a top-level field)',
    (_verb, shape, outcome) => {
      const method = requireMethod(oneBusAway, 'schedule_for_stop');
      const date = requireParameter(method, 'date');
      const holder: IParameterModel = {
        ...date,
        type: toDateHolderType(shape, date.type, requireTextProperty(oneBusAway)),
      };
      const parameters = method.parameters.map((parameter) =>
        parameter === date ? holder : parameter,
      );
      const changed = { ...method, parameters };
      const modelsByName = modelFileService.mapModelsByName(oneBusAway);
      const location = requireLocation(oneBusAway, 'schedule_for_stop');

      expect(
        describeRefusal(() =>
          paramsFileService.buildParamsModule(changed, ['types'], {
            modelsByName,
            casing: oneBusAway.casing,
            sortsRequestFields: true,
          }),
        ),
      ).toBe(outcome);
      expect(
        describeRefusal(() =>
          resourceFileService.buildResourceFile(
            oneBusAway,
            { ...location, resource: { ...location.resource, methods: [changed] } },
            modelsByName,
          ),
        ),
      ).toBe(outcome);
    },
  );

  it('refuses a date beside a date-time in one params module, where the datetime class would shadow the module (UNCONFIRMED: no pinned module has both)', () => {
    const method = requireMethod(oneBusAway, 'schedule_for_stop');
    const date = requireParameter(method, 'date');
    if (date.type.kind !== TypeReferenceKind.primitive) {
      throw new Error('date is a string');
    }
    const time: IParameterModel = {
      ...date,
      name: 'time',
      wireName: 'time',
      type: { ...date.type, format: 'date-time' },
    };
    let reason = 'written';
    try {
      paramsFileService.buildParamsModule(
        { ...method, parameters: [...method.parameters, time] },
        ['types'],
        {
          modelsByName: modelFileService.mapModelsByName(oneBusAway),
          casing: oneBusAway.casing,
          sortsRequestFields: true,
        },
      );
    } catch (error) {
      reason = error instanceof UnwritableSdkModelException ? error.reason : String(error);
    }

    expect(reason).toBe(
      'the datetime module beside the name datetime imported from datetime, which no pinned SDK shows',
    );
  });

  it('refuses that method as Unsupported/NotYetWritten through the shape finder, not as an internal error (task 1312 fix round C-1)', () => {
    const method = requireMethod(oneBusAway, 'schedule_for_stop');
    const date = requireParameter(method, 'date');
    if (date.type.kind !== TypeReferenceKind.primitive) {
      throw new Error('date is a string');
    }
    const time: IParameterModel = {
      ...date,
      name: 'time',
      wireName: 'time',
      type: { ...date.type, format: 'date-time' },
    };
    const changed = { ...method, parameters: [...method.parameters, time] };
    const model = withPythonPackage(
      {
        ...oneBusAway,
        resources: oneBusAway.resources.map((resource) =>
          resource.name === 'schedule_for_stop'
            ? { ...resource, methods: resource.methods.map((it) => (it === method ? changed : it)) }
            : resource,
        ),
      },
      'onebusaway',
    );

    const { shapes } = createTestPythonModule().pythonWriter.inspect(model);

    expect(
      shapes
        .filter(({ subject }) => subject === `schedule_for_stop.${method.name}`)
        .map(({ description, userPhrase }) => ({ description, userPhrase })),
    ).toEqual([
      {
        description: `method schedule_for_stop.${method.name}: the datetime module beside the name datetime imported from datetime, which no pinned SDK shows`,
        userPhrase: 'a module import that a name of the same module would shadow is not supported',
      },
    ]);
  });
});
