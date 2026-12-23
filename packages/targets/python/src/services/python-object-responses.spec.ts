import {
  type IMethodModel,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPrimitiveTypeReference,
  PrimitiveKind,
  ModelWireUse,
  ModelNamingService,
  type ISdkModel,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { ModelRenameService, UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { findResponseClassName } from '../constants/method-responses.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import { oneBusAwaySurface } from '../test-support/python-surface-fixtures.spec-support.js';
import {
  buildSurfaceModel,
  listPinnedFiles,
  readPinnedFile,
} from '../test-support/python-surface.spec-support.js';
import { PythonApiMdLineService } from './python-api-md-line.service.js';
import {
  createTestPythonModule,
  createTestResourceFileService,
  createTestTypesServices,
  formatPythonSource,
  formatTypeModule,
  toModelReference,
} from './python-fixture.spec-support.js';
import { PythonLayoutService } from './python-layout.service.js';
import { PythonNamingService } from './python-naming.service.js';
import { PythonNamingOverrideService } from './python-naming-override.service.js';

const { modelFileService, pythonLayoutService } = createTestTypesServices();
const resourceFileService = createTestResourceFileService();

/** A `date` string, the format no pinned SDK shows in a model. */
const dateType: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: 'date',
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};
const pythonNamingService = new PythonNamingService(new ModelNamingService());
const apiMdLineService = new PythonApiMdLineService(
  new PythonLayoutService(pythonNamingService),
  pythonNamingService,
);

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
 * A method whose inline-object response composes other models.
 *
 * @param method - a method with an inline-object response.
 * @param composedModels - the models the response composes.
 * @returns the changed method.
 */
function withComposedModels(
  method: IMethodModel,
  composedModels: readonly IModelTypeReference[],
): IMethodModel {
  const { responseType } = method;
  if (responseType?.kind !== TypeReferenceKind.object) {
    throw new Error(`${method.name} returns an inline object`);
  }
  return { ...method, responseType: { ...responseType, composedModels } };
}

/**
 * Describes why writing something is refused.
 *
 * @param write - writes it.
 * @returns `<subject>: <reason>`, or `written`.
 */
function describeRefusal(write: () => unknown): string {
  try {
    write();
    return 'written';
  } catch (error) {
    if (error instanceof UnwritableSdkModelException) {
      return `${error.subject}: ${error.reason}`;
    }
    throw error;
  }
}

/**
 * Lists a module's statements as the comparison reads them: no header comment, no blank line and
 * no docstring (the writer writes none yet), each line trimmed of its trailing spaces.
 *
 * @param source - the module's source.
 * @returns the lines.
 */
function listStatementLines(source: string): string[] {
  const statements: string[] = [];
  let isInDocstring = false;
  for (const line of source.split('\n')) {
    const trimmed = line.trim();
    const quoteCount = trimmed.split('"""').length - 1;
    if (isInDocstring || quoteCount > 0) {
      isInDocstring = quoteCount === 1 ? !isInDocstring : isInDocstring;
      continue;
    }
    if (trimmed !== '' && !trimmed.startsWith('#')) {
      statements.push(line.trimEnd());
    }
  }
  return statements;
}

/**
 * Lists every written O method whose response is an inline object, with its resource's location.
 *
 * @param model - the O SDK model.
 * @returns each pair of where the resource is written and the method.
 */
function listObjectResponseMethods(
  model: ISdkModel,
): Array<readonly [IPythonResourceLocation, IMethodModel]> {
  return pythonLayoutService.listWrittenResources(model).flatMap((location) =>
    pythonLayoutService
      .listWrittenMethods(location.resource.methods)
      .filter(({ responseType }) => responseType?.kind === TypeReferenceKind.object)
      .map((method) => [location, method] as const),
  );
}

/**
 * Groups a module's statement lines by the top-level class they sit in, so a comparison keeps class
 * membership and multiplicity while ignoring order: the lines before the first class are the
 * module's own group, and each group's lines are sorted.
 *
 * @param lines - the statement lines, in file order.
 * @returns each group rendered as `<class line>: <sorted lines joined>`, sorted.
 */
function groupLinesByClass(lines: readonly string[]): string[] {
  const groups: string[][] = [['<module>']];
  for (const line of lines) {
    if (line.startsWith('class ')) {
      groups.push([line]);
    } else {
      groups.at(-1)?.push(line.trim());
    }
  }
  return groups.map(([head, ...body]) => `${head ?? ''}: ${body.sort().join(' | ')}`).sort();
}

/**
 * Builds a method whose response is the given inline object type, from a method returning one.
 *
 * @param method - a method with an inline-object response.
 * @param change - the response type's fields to replace.
 * @returns the changed method.
 */
function withResponseObject(
  method: IMethodModel,
  change: Partial<IObjectTypeReference>,
): IMethodModel {
  const { responseType } = method;
  if (responseType?.kind !== TypeReferenceKind.object) {
    throw new Error(`${method.name} returns an inline object`);
  }
  return { ...method, responseType: { ...responseType, ...change } };
}

describe('responses that are not declared models, as O writes them (M5a task 477)', () => {
  let oneBusAway: ISdkModel;

  beforeAll(async () => {
    // The model as the writer writes it, its type names respelled as Python writes them (481-T).
    oneBusAway = new PythonNamingOverrideService(
      pythonNamingService,
      new ModelRenameService(),
    ).applyNamingOverrides(await buildSurfaceModel(oneBusAwaySurface, false));
  });

  /*
   * Each module is compared class by class, each class's lines as a sorted multiset: O orders the
   * fields of a class (and so its nested classes) its own way, which 12 of these modules show and
   * stainlex does not follow (`python-output-observed-v1-3.md`, task 409 update item 7: the field
   * order conflicts across the SDKs and the writer keeps spec order, UNCONFIRMED). The cited module,
   * whose fields need no reordering, is compared line by line.
   */
  it('writes each of the 28 inline-object responses (the 26 refused before, and the two of the date-format methods) as the pinned module: the class extending the composed model, its nested classes and __all__ (O types/current_time_retrieve_response.py:3-27@b90fe1f)', async () => {
    const modelsByName = modelFileService.mapModelsByName(oneBusAway);
    const pinnedPaths = new Set(listPinnedFiles(oneBusAwaySurface));
    const methods = listObjectResponseMethods(oneBusAway);
    const compared = await Promise.all(
      methods.map(async ([location, method]) => {
        const module = modelFileService.buildResponseModule(
          method,
          location.typesDirectory,
          modelsByName,
          oneBusAway.casing,
        );
        const path = `${module?.modulePath.join('/') ?? 'none'}.py`;
        const pinned = pinnedPaths.has(path)
          ? listStatementLines(readPinnedFile(oneBusAwaySurface, path))
          : [];
        const written = module === null ? [] : listStatementLines(await formatTypeModule(module));
        return { path, written, pinned };
      }),
    );

    expect(methods.length).toBe(28);
    const differences = compared.flatMap(({ path, written, pinned }) => {
      const writtenGroups = groupLinesByClass(written);
      const pinnedGroups = groupLinesByClass(pinned);
      return [
        ...writtenGroups
          .filter((group) => !pinnedGroups.includes(group))
          .map((group) => `${path} + ${group}`),
        ...pinnedGroups
          .filter((group) => !writtenGroups.includes(group))
          .map((group) => `${path} - ${group}`),
      ];
    });
    const reordered = compared.filter(
      ({ written, pinned }) => written.join('\n') !== pinned.join('\n'),
    );

    expect(differences).toEqual([]);
    expect(reordered.length).toBe(12);
    const currentTime = compared.find(
      ({ path }) => path === 'types/current_time_retrieve_response.py',
    );
    expect(currentTime?.written).toEqual(currentTime?.pinned);
  });

  it('returns the class and passes it as cast_to, imported from its module (O resources/current_time.py:17,51,58@b90fe1f)', async () => {
    const location = requireLocation(oneBusAway, 'current_time');
    const file = resourceFileService.buildResourceFile(
      oneBusAway,
      location,
      modelFileService.mapModelsByName(oneBusAway),
    );
    const written = (await formatPythonSource(file)).split('\n').map((line) => line.trim());
    const pinned = readPinnedFile(oneBusAwaySurface, 'resources/current_time.py').split('\n');

    expect(written).toEqual(
      expect.arrayContaining([17, 51, 58].map((line) => pinned[line - 1]?.trim())),
    );
  });

  it('links the class in api.md (O api.md:65@b90fe1f)', () => {
    const method = requireMethod(oneBusAway, 'current_time');
    const pinned = readPinnedFile(oneBusAwaySurface, '../../api.md').split('\n');

    expect(
      apiMdLineService.renderMethodLine(
        method,
        {
          clientPath: 'client.current_time',
          filePath: 'src/onebusaway/resources/current_time.py',
        },
        oneBusAway,
      ),
    ).toBe(pinned[64]);
  });

  it('extends BaseModel when the object composes no model (H types/workspaces/peer_chat_response.py:8@9be4f05; A types/beta/skill_create_response.py:10@40155da corroborates)', async () => {
    const method = requireMethod(oneBusAway, 'current_time');
    const module = modelFileService.buildResponseModule(
      withComposedModels(method, []),
      ['types'],
      modelFileService.mapModelsByName(oneBusAway),
      oneBusAway.casing,
    );
    if (module === null) {
      throw new Error('the response is written as a class');
    }

    expect(await formatTypeModule(module)).toContain(
      'class CurrentTimeRetrieveResponse(BaseModel):\n    data: CurrentTimeRetrieveResponseData\n',
    );
  });

  it('refuses a declared model whose module a response class is written in', () => {
    const [references] = oneBusAway.models;
    if (references === undefined) {
      throw new Error('O declares References');
    }
    const colliding: ISdkModel = {
      ...oneBusAway,
      models: [
        ...oneBusAway.models,
        { ...references, name: 'CurrentTimeRetrieveResponse', resourcePath: ['current_time'] },
      ],
    };

    expect(
      createTestPythonModule()
        .pythonWriter.inspect(colliding)
        .shapes.map(({ description }) => description),
    ).toContain(
      'model CurrentTimeRetrieveResponse: a module name a method response has (Python/DuplicateDeclaration)',
    );
  });

  it('refuses what no pinned SDK shows: two composed models, and a composed model that is no object model', () => {
    const method = requireMethod(oneBusAway, 'current_time');
    const modelsByName = modelFileService.mapModelsByName(oneBusAway);
    const wrapper = modelsByName.get('ResponseWrapper');
    if (wrapper === undefined) {
      throw new Error('O declares ResponseWrapper');
    }
    const aliasModels = new Map([
      ...modelsByName,
      ['Code', { ...wrapper, name: 'Code', nonObjectType: toModelReference('ResponseWrapper') }],
    ]);
    const twice = withComposedModels(method, [
      toModelReference('ResponseWrapper'),
      toModelReference('References'),
    ]);

    expect(findResponseClassName(twice)).toBeNull();
    expect(
      describeRefusal(() =>
        modelFileService.buildResponseModule(
          withComposedModels(method, [toModelReference('Code')]),
          ['types'],
          aliasModels,
          oneBusAway.casing,
        ),
      ),
    ).toBe('method retrieve: a response composing Code, which is no written object model');
  });
  it.each([
    ['a nullable object', { isNullable: true }],
    ['an object of no properties', { properties: [] }],
    ['an object with a map of other properties', { additionalProperties: dateType }],
  ] as const)(
    'refuses %s as a response, which no pinned SDK writes as a class (UNCONFIRMED)',
    (_shape, change) => {
      const method = withResponseObject(requireMethod(oneBusAway, 'current_time'), change);
      const resources = oneBusAway.resources.map((resource) =>
        resource.name === 'current_time' ? { ...resource, methods: [method] } : resource,
      );

      expect(findResponseClassName(method)).toBeNull();
      expect(
        createTestPythonModule()
          .pythonWriter.inspect({ ...oneBusAway, resources })
          .shapes.map(({ description }) => description),
      ).toContain('method current_time.retrieve: a response that is not a declared model');
    },
  );

  it('refuses a date in a response class, as in a declared model (UNCONFIRMED: no pinned SDK shows a date in a model)', () => {
    const method = requireMethod(oneBusAway, 'current_time');
    const [data] =
      method.responseType?.kind === TypeReferenceKind.object ? method.responseType.properties : [];
    if (data === undefined) {
      throw new Error('current_time returns an object with properties');
    }
    const dated = withResponseObject(method, {
      properties: [{ ...data, wireName: 'day', type: dateType }],
    });

    expect(
      describeRefusal(() =>
        modelFileService.buildResponseModule(
          dated,
          ['types'],
          modelFileService.mapModelsByName(oneBusAway),
          oneBusAway.casing,
        ),
      ),
    ).toBe('method retrieve: a string of the date format');
  });

  it('refuses a date in a declared model on its response side (UNCONFIRMED: no pinned SDK shows a date in a model)', () => {
    const modelsByName = modelFileService.mapModelsByName(oneBusAway);
    const wrapper = modelsByName.get('ResponseWrapper');
    const [text] = wrapper?.properties ?? [];
    if (wrapper === undefined || text === undefined) {
      throw new Error('O declares ResponseWrapper with properties');
    }
    const dated = {
      ...wrapper,
      wireUse: ModelWireUse.response,
      properties: [{ ...text, wireName: 'day', type: dateType }],
    };

    expect(
      describeRefusal(() =>
        modelFileService.buildModelModule(
          dated,
          { modelsByName, casing: oneBusAway.casing, sortsRequestFields: true },
          PythonTypeSide.model,
        ),
      ),
    ).toMatch(/: a string of the date format$/);
  });
});
