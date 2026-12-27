import {
  HttpMethod,
  type IMethodModel,
  ParameterLocation,
  type ISdkModel,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import { oneBusAwaySurface } from '../test-support/python-surface-fixtures.spec-support.js';
import { buildSurfaceModel, readPinnedFile } from '../test-support/python-surface.spec-support.js';
import {
  createTestPythonModule,
  createTestResourceFileService,
  createTestTypesServices,
  formatPythonSource,
  skeletonFixtureDirectory,
} from './python-fixture.spec-support.js';

const resourceFileService = createTestResourceFileService();
const { modelFileService, paramsFileService, pythonLayoutService } = createTestTypesServices();

/**
 * Reads lines of a pinned O file, without their indentation.
 *
 * @param path - the file below `src/onebusaway/`.
 * @param lines - the 1-based line numbers.
 * @returns the lines, trimmed.
 */
function readPinnedLines(path: string, lines: readonly number[]): string[] {
  const pinned = readPinnedFile(oneBusAwaySurface, path).split('\n');
  return lines.map((line) => pinned[line - 1]?.trim() ?? '');
}

/**
 * Lists a text's lines without their indentation.
 *
 * @param text - the text.
 * @returns the trimmed lines.
 */
function listTrimmedLines(text: string): string[] {
  return text.split('\n').map((line) => line.trim());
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
 * Writes a resource's module.
 *
 * @param model - the SDK model.
 * @param name - the resource's config name.
 * @returns the formatted module's trimmed lines.
 */
async function writeResourceLines(model: ISdkModel, name: string): Promise<string[]> {
  const file = resourceFileService.buildResourceFile(
    model,
    requireLocation(model, name),
    modelFileService.mapModelsByName(model),
  );
  return listTrimmedLines(await formatPythonSource(file));
}

/**
 * Writes the params module of a resource's first method.
 *
 * @param model - the SDK model.
 * @param name - the resource's config name.
 * @returns the module's trimmed lines.
 */
function writeParamsLines(model: ISdkModel, name: string): string[] {
  const [method] = requireLocation(model, name).resource.methods;
  if (method === undefined) {
    throw new Error(`resource ${name} has no method`);
  }
  const module = paramsFileService.buildParamsModule(method, ['types'], {
    modelsByName: modelFileService.mapModelsByName(model),
    casing: model.casing,
    sortsRequestFields: true,
  });
  return listTrimmedLines(module.content);
}

/**
 * Lists the descriptions of the shapes the writer refuses.
 *
 * @param model - the SDK model.
 * @returns the descriptions.
 */
function describeShapes(model: ISdkModel): string[] {
  return createTestPythonModule()
    .pythonWriter.inspect(model)
    .shapes.map(({ description }) => description);
}

/**
 * The skeleton model with its `cards` resource's one method changed.
 *
 * @param model - the skeleton model.
 * @param change - the method's changed fields.
 * @returns the changed model.
 */
function withMethod(model: ISdkModel, change: Partial<IMethodModel>): ISdkModel {
  return {
    ...model,
    resources: model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map((method) => ({ ...method, ...change })),
    })),
  };
}

describe('wire names mapped to Python identifiers, as O writes them (M5a task 476)', () => {
  let oneBusAway: ISdkModel;

  beforeAll(async () => {
    oneBusAway = await buildSurfaceModel(oneBusAwaySurface, false);
  });

  it('renames a camelCase path parameter in the signature, its guard and the path template (O resources/agency.py:45,66-67,69@b90fe1f)', async () => {
    expect(await writeResourceLines(oneBusAway, 'agency')).toEqual(
      expect.arrayContaining(readPinnedLines('resources/agency.py', [45, 66, 67, 69])),
    );
  });

  it('passes a camelCase query parameter by its Python name and keeps the wire name on the params type (O resources/stops_for_location.py:48,94, types/stops_for_location_list_params.py:16,22@b90fe1f)', async () => {
    expect(await writeResourceLines(oneBusAway, 'stops_for_location')).toEqual(
      expect.arrayContaining(readPinnedLines('resources/stops_for_location.py', [48, 50, 94, 96])),
    );
    expect(writeParamsLines(oneBusAway, 'stops_for_location')).toEqual(
      expect.arrayContaining(readPinnedLines('types/stops_for_location_list_params.py', [16, 22])),
    );
  });

  it('writes the trip-details resource as trip_details (O resources/trip_details.py:24,46,48,88,96,195-196,199, types/trip_detail_retrieve_params.py:13@b90fe1f)', async () => {
    const location = requireLocation(oneBusAway, 'trip-details');

    expect(location).toMatchObject({
      names: ['trip-details'],
      className: 'TripDetailsResource',
      propertyPath: ['trip_details'],
      filePath: 'src/onebusaway/resources/trip_details.py',
    });
    expect(await writeResourceLines(oneBusAway, 'trip-details')).toEqual(
      expect.arrayContaining(
        readPinnedLines('resources/trip_details.py', [24, 46, 48, 88, 96, 195, 196, 199]),
      ),
    );
    expect(writeParamsLines(oneBusAway, 'trip-details')).toEqual(
      expect.arrayContaining(readPinnedLines('types/trip_detail_retrieve_params.py', [13])),
    );
  });
});

describe('a hyphenated resource and camelCase parameters, written whole (M5a task 476)', () => {
  let skeleton: ISdkModel;

  beforeAll(async () => {
    skeleton = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
  });

  /**
   * The skeleton model with its `cards` resource renamed `card-details`, and its path parameter's
   * name and wire name made camelCase.
   */
  function withCardDetails(model: ISdkModel): ISdkModel {
    const toCamelCase = (method: IMethodModel): IMethodModel => ({
      ...method,
      path: method.path.replace('{card_id}', '{cardID}'),
      parameters: method.parameters.map((parameter) =>
        parameter.name === 'card_id'
          ? { ...parameter, name: 'cardID', wireName: 'cardID' }
          : parameter,
      ),
    });
    return {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        name: 'card-details',
        methods: resource.methods.map(toCamelCase),
      })),
    };
  }

  it('reaches the resource as client.card_details, from resources/card_details.py (O _client.py:299-302,971-972@b90fe1f)', async () => {
    const model = withCardDetails(skeleton);
    const { pythonWriter } = createTestPythonModule();

    expect(pythonWriter.inspect(model).shapes).toEqual([]);
    const files = await pythonWriter.write(model, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const byPath = new Map(files.map(({ path, content }) => [path, content]));
    const client = listTrimmedLines(byPath.get('src/acme/_client.py') ?? '');

    expect([...byPath.keys()]).toContain('src/acme/resources/card_details.py');
    expect(client).toEqual(
      expect.arrayContaining([
        'def card_details(self) -> CardDetailsResource:',
        'from .resources.card_details import CardDetailsResource',
        'from .resources import card_details',
        'def card_details(self) -> card_details.CardDetailsResourceWithRawResponse:',
        'return CardDetailsResourceWithRawResponse(self._client.card_details)',
      ]),
    );
    expect(listTrimmedLines(byPath.get('src/acme/resources/card_details.py') ?? '')).toEqual(
      expect.arrayContaining(['card_id: str,']),
    );
  });

  it('tests the resource through client.card_details (O tests/api_resources/test_trip_details.py:22,65@b90fe1f)', async () => {
    const model = withCardDetails(skeleton);
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const byPath = new Map(files.map(({ path, content }) => [path, content]));
    const tests = byPath.get('tests/api_resources/test_card_details.py') ?? '';

    expect(listTrimmedLines(tests)).toEqual(
      expect.arrayContaining(['card_detail = client.card_details.retrieve(']),
    );
    expect(tests).toContain("Expected a non-empty value for `card_id` but received ''");
  });

  it('cases a camelCase path, query (task 476) or body parameter (task 520-P-init, UNCONFIRMED); still refuses a keyword, one Python name taken twice by a path and a query parameter, and a cased name a request option has; a path and a body field of one name are renamed (task 1323)', () => {
    const [retrieve] = skeleton.resources[0]?.methods ?? [];
    const [cardId] = retrieve?.parameters ?? [];
    if (cardId === undefined) {
      throw new Error('cards.retrieve has a card_id parameter');
    }
    const cardIdCamel = { ...cardId, name: 'cardID', wireName: 'cardID' };
    const camelPath = { path: '/cards/{cardID}', paramsTypeName: 'CardRetrieveParams' };
    const query = {
      ...cardId,
      location: ParameterLocation.query,
      isPositional: false,
      isRequired: false,
    };

    expect(
      describeShapes(
        withMethod(skeleton, {
          ...camelPath,
          parameters: [cardIdCamel, { ...query, name: 'latSpan', wireName: 'latSpan' }],
        }),
      ),
    ).toEqual([]);
    expect(
      describeShapes(
        withMethod(skeleton, {
          ...camelPath,
          parameters: [cardIdCamel, { ...query, name: 'card_id', wireName: 'card_id' }],
        }),
      ),
    ).toEqual([
      'method cards.retrieve: parameter card_id: the Python name card_id of another parameter',
    ]);
    expect(
      describeShapes(
        withMethod(skeleton, {
          ...camelPath,
          parameters: [cardIdCamel, { ...query, name: 'extraQuery', wireName: 'extraQuery' }],
        }),
      ),
    ).toEqual([
      'method cards.retrieve: parameter extraQuery: the name of the request option extra_query',
    ]);
    expect(
      describeShapes(
        withMethod(skeleton, {
          ...camelPath,
          httpMethod: HttpMethod.post,
          parameters: [
            cardIdCamel,
            { ...query, name: 'cardName', wireName: 'cardName', location: ParameterLocation.body },
          ],
        }),
      ),
    ).toEqual([]);
    expect(
      describeShapes(
        withMethod(skeleton, {
          ...camelPath,
          httpMethod: HttpMethod.post,
          parameters: [
            cardIdCamel,
            { ...query, name: 'card_id', wireName: 'card_id', location: ParameterLocation.body },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('cases a hyphenated resource name, and refuses one casing makes no identifier of (task 476)', () => {
    const [cards] = skeleton.resources;
    if (cards === undefined) {
      throw new Error('the skeleton fixture has a cards resource');
    }

    expect(
      describeShapes({ ...skeleton, resources: [{ ...cards, name: 'card-details' }] }),
    ).toEqual([]);
    expect(describeShapes({ ...skeleton, resources: [{ ...cards, name: 'import' }] })).toEqual([
      'resource import: a name that is no snake_case Python identifier',
    ]);
  });
});

/**
 * Lists the argument names of each method signature in a Python module, by method, in the order
 * the module declares them: the names between `def <method>(self,` and the request options'
 * comment, `*` left out. A sync class comes first in a resource module, so the first `def` of a
 * name is the sync method's.
 *
 * @param lines - the module's trimmed lines.
 * @returns the argument names of each method's first signature.
 */
function listSignatureArguments(lines: readonly string[]): Map<string, string[]> {
  const signatures = new Map<string, string[]>();
  lines.forEach((line, index) => {
    const methodName = /^def (\w+)\($/.exec(line)?.[1];
    if (methodName === undefined || signatures.has(methodName) || lines[index + 1] !== 'self,') {
      return;
    }
    const end = lines.findIndex(
      (candidate, candidateIndex) =>
        candidateIndex > index && (candidate.startsWith('#') || candidate.startsWith(')')),
    );
    signatures.set(
      methodName,
      lines
        .slice(index + 2, end)
        .filter((argument) => argument !== '*,')
        .map((argument) => argument.split(':')[0] ?? ''),
    );
  });
  return signatures;
}

describe("every O method's signature, against the pinned one (task 476 fix round, review I-2)", () => {
  let oneBusAway: ISdkModel;

  beforeAll(async () => {
    oneBusAway = await buildSurfaceModel(oneBusAwaySurface, false);
  });

  it('names the arguments of every O method as O does, the renamed ones among them (names only: the keyword order is not compared)', async () => {
    const compared = await Promise.all(
      pythonLayoutService.listWrittenResources(oneBusAway).map(async (location) => {
        const name = location.names.join('.');
        const pinned = listSignatureArguments(
          listTrimmedLines(
            readPinnedFile(oneBusAwaySurface, `${location.modulePath.join('/')}.py`),
          ),
        );
        const writtenLines = await writeResourceLines(oneBusAway, location.resource.name);
        return [...listSignatureArguments(writtenLines)].map(([methodName, argumentNames]) => ({
          method: `${name}.${methodName}`,
          written: argumentNames,
          pinned: pinned.get(methodName) ?? null,
        }));
      }),
    );
    const methods = compared.flat();
    const renamedCount = methods
      .flatMap(({ written }) => written)
      .filter((argumentName) => argumentName.includes('_')).length;

    expect(
      methods.filter(
        ({ written, pinned }) =>
          pinned === null || [...written].sort().join() !== [...pinned].sort().join(),
      ),
    ).toEqual([]);
    expect(methods.length).toBe(30);
    expect(renamedCount).toBeGreaterThan(0);
  });

  it('onebusaway-python-1.31.0: orders the arguments of every O method as O does, the required first, each group alphabetically (parity round 1, M7; O resources/arrival_and_departure.py:52-56@b90fe1f)', async () => {
    const compared = await Promise.all(
      pythonLayoutService.listWrittenResources(oneBusAway).map(async (location) => {
        const pinned = listSignatureArguments(
          listTrimmedLines(
            readPinnedFile(oneBusAwaySurface, `${location.modulePath.join('/')}.py`),
          ),
        );
        const writtenLines = await writeResourceLines(oneBusAway, location.resource.name);
        return [...listSignatureArguments(writtenLines)].map(([methodName, argumentNames]) => ({
          method: `${location.names.join('.')}.${methodName}`,
          written: argumentNames,
          pinned: pinned.get(methodName) ?? null,
        }));
      }),
    );

    expect(
      compared.flat().filter(({ written, pinned }) => written.join() !== pinned?.join()),
    ).toEqual([]);
  });
});
