import {
  type IMethodModel,
  type IModelDefinition,
  type IParameterModel,
  type IResourceModel,
  type ISdkModel,
  ModelNamingService,
  ModelWireUse,
  OptionTransportLocation,
  ParameterLocation,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { stainlexVersion } from '../../../../core/src/constants/stainlex-version.constant.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import {
  anthropicSurface,
  oneBusAwaySurface,
} from '../test-support/python-surface-fixtures.spec-support.js';
import { buildSurfaceModel, readPinnedFile } from '../test-support/python-surface.spec-support.js';
import {
  createTestPythonModule,
  createTestResourceFileService,
  createTestTypesServices,
  formatPythonSource,
  formatTypeModule,
  toModelReference,
} from './python-fixture.spec-support.js';
import { PythonApiMdLineService } from './python-api-md-line.service.js';
import { PythonLayoutService } from './python-layout.service.js';
import { PythonNamingService } from './python-naming.service.js';

const resourceFileService = createTestResourceFileService();

/**
 * Builds the `api.md` line writer.
 *
 * @returns the service.
 */
function createApiMdLineService(): PythonApiMdLineService {
  const pythonNamingService = new PythonNamingService(new ModelNamingService());
  return new PythonApiMdLineService(
    new PythonLayoutService(pythonNamingService),
    pythonNamingService,
  );
}
const { modelFileService, paramsFileService, pythonLayoutService } = createTestTypesServices();

/** A header name Python takes as it is, so only the changed property refuses a scalar header. */
const plainHeaderName = { name: 'api_key', wireName: 'api_key' };

/** A plain string, an item a header list joins as it is. */
const stringType: TypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/**
 * Reads lines of a pinned file, trimmed.
 *
 * @param path - the file below `src/<pkg>/`.
 * @param lines - the 1-based line numbers.
 * @param isOneBusAway - whether the file is O's, else A's.
 * @returns the lines.
 */
function readPinnedLines(path: string, lines: readonly number[], isOneBusAway = false): string[] {
  const fixture = isOneBusAway ? oneBusAwaySurface : anthropicSurface;
  const pinned = readPinnedFile(fixture, path).split('\n');
  return lines.map((line) => pinned[line - 1]?.trim() ?? '');
}

/**
 * Finds a written resource, sub-resources included, by its property path.
 *
 * @param model - the SDK model.
 * @param propertyPath - the resource's dotted property path, such as `messages.batches`.
 * @returns where the resource is written.
 */
function requireLocation(model: ISdkModel, propertyPath: string): IPythonResourceLocation {
  const walk = (locations: readonly IPythonResourceLocation[]): IPythonResourceLocation[] =>
    locations.flatMap((location) => [location, ...walk(location.subresources)]);
  const location = walk(pythonLayoutService.listWrittenResources(model)).find(
    (candidate) => candidate.propertyPath.join('.') === propertyPath,
  );
  if (location === undefined) {
    throw new Error(`no resource ${propertyPath}`);
  }
  return location;
}

/**
 * Writes a resource module and lists its lines, trimmed.
 *
 * @param model - the SDK model.
 * @param propertyPath - the resource's dotted property path.
 * @returns the lines.
 */
async function listResourceLines(model: ISdkModel, propertyPath: string): Promise<string[]> {
  const file = resourceFileService.buildResourceFile(
    model,
    requireLocation(model, propertyPath),
    modelFileService.mapModelsByName(model),
  );
  return (await formatPythonSource(file)).split('\n').map((line) => line.trim());
}

/**
 * Lists what the writer refuses of a model.
 *
 * @param model - the SDK model.
 * @returns each refusal's description.
 */
function describeShapes(model: ISdkModel): string[] {
  return createTestPythonModule()
    .pythonWriter.inspect(model)
    .shapes.map(({ description }) => description);
}

/**
 * Rewrites every resource, sub-resources included.
 *
 * @param model - the SDK model.
 * @param change - maps a resource to its replacement.
 * @returns the changed model.
 */
function mapResources(
  model: ISdkModel,
  change: (resource: IResourceModel) => IResourceModel,
): ISdkModel {
  const mapResource = (resource: IResourceModel): IResourceModel =>
    change({ ...resource, subresources: resource.subresources.map(mapResource) });
  return { ...model, resources: model.resources.map(mapResource) };
}

/**
 * Lists the lines of a written file that follow a line, contiguous.
 *
 * @param lines - the file's trimmed lines.
 * @param first - the line to start at, which must occur.
 * @param count - how many lines to take, the first included.
 * @returns the lines.
 */
function listLinesFrom(lines: readonly string[], first: string, count: number): string[] {
  const index = lines.indexOf(first);
  if (index < 0) {
    throw new Error(`no line ${first}`);
  }
  return lines.slice(index, index + count);
}

/**
 * Rewrites every parameter of every method, sub-resources included.
 *
 * @param model - the SDK model.
 * @param change - maps a parameter to its replacement.
 * @returns the changed model.
 */
function mapParameters(
  model: ISdkModel,
  change: (parameter: IParameterModel, method: IMethodModel) => IParameterModel,
): ISdkModel {
  const mapResource = (resource: IResourceModel): IResourceModel => ({
    ...resource,
    methods: resource.methods.map((method) => ({
      ...method,
      parameters: method.parameters.map((parameter) => change(parameter, method)),
    })),
    subresources: resource.subresources.map(mapResource),
  });
  return { ...model, resources: model.resources.map(mapResource) };
}

/**
 * A's model with `AnthropicBeta` declared, as A's generated output shows it declared: the union of a
 * string and its betas, whose params twin is `AnthropicBetaParam` (`A types/anthropic_beta_param.py:10@40155da`).
 * The parity config leaves it inline, which task 480 writes as `List[Union[str, Literal[...]]]`, and
 * declares no such model. Since task 481 the surface fixture declares it, labelled derived; this spec
 * builds the parity config as committed, without that insertion, so both forms stay covered.
 *
 * @param model - A's SDK model from the parity config.
 * @returns the model, each `betas` list item the declared model.
 */
function declareAnthropicBeta(model: ISdkModel): ISdkModel {
  const betas = requireBetas(model);
  const [template] = model.models;
  if (betas.type.kind !== TypeReferenceKind.array || template === undefined) {
    throw new Error('A sends anthropic-beta as a list, and declares models');
  }
  const union = betas.type.items;
  const declared = mapParameters(model, (parameter) =>
    parameter.wireName === 'anthropic-beta' && parameter.type.kind === TypeReferenceKind.array
      ? { ...parameter, type: { ...parameter.type, items: toModelReference('AnthropicBeta') } }
      : parameter,
  );
  const anthropicBeta: IModelDefinition = {
    ...template,
    name: 'AnthropicBeta',
    resourcePath: ['models'],
    properties: [],
    wireUse: ModelWireUse.request,
    nonObjectType: union,
  };
  return { ...declared, models: [...declared.models, anthropicBeta] };
}

/**
 * Finds a method of a written resource by name.
 *
 * @param model - the SDK model.
 * @param propertyPath - the resource's dotted property path.
 * @param name - the method's name.
 * @returns the method.
 */
function requireMethod(model: ISdkModel, propertyPath: string, name: string): IMethodModel {
  const method = requireLocation(model, propertyPath).resource.methods.find(
    (candidate) => candidate.name === name,
  );
  if (method === undefined) {
    throw new Error(`${propertyPath} has no method ${name}`);
  }
  return method;
}

describe('a header the client sends, and a header parameter, as A writes them (M5a task 478)', () => {
  let anthropic: ISdkModel;
  let declared: ISdkModel;

  beforeAll(async () => {
    anthropic = await buildSurfaceModel({ ...anthropicSurface, configInsertions: [] }, false);
    declared = declareAnthropicBeta(anthropic);
  });

  it('leaves anthropic-version, which the client sends on every request, out of the signature (A resources/messages/batches.py:89-92,95-99, _client.py:180@40155da; the tail comment is stainlex wording)', async () => {
    const batches = await listResourceLines(anthropic, 'messages.batches');
    const signature = readPinnedLines('resources/messages/batches.py', [89, 90, 91, 92]);
    const tail = readPinnedLines('resources/messages/batches.py', range(95, 99));
    const comment = batches[batches.indexOf(signature[3] ?? '') + 1] ?? '';

    expect(comment).toMatch(/^# /);
    expect(batches.join('\n')).toContain([...signature, comment, ...tail].join('\n'));
    expect(
      batches.some(
        (line) => line.includes('anthropic_version') || line.includes('anthropic-version'),
      ),
    ).toBe(false);
  });

  it('writes the betas header list as an optional keyword argument joined with commas into extra_headers (A resources/models.py:12,19,48,77-80@40155da)', async () => {
    const models = await listResourceLines(declared, 'models');

    expect(models).toEqual(
      expect.arrayContaining(readPinnedLines('resources/models.py', [12, 19, 48, 77, 78, 79, 80])),
    );
    expect(
      models.filter((line) => line === readPinnedLines('resources/models.py', [78])[0]),
    ).toHaveLength(4);
  });

  it('keeps betas out of the query dict and in the params type under its alias (A types/model_list_params.py:33, resources/models.py:142-149@40155da)', async () => {
    const module = paramsFileService.buildParamsModule(
      requireMethod(declared, 'models', 'list'),
      ['types'],
      {
        modelsByName: modelFileService.mapModelsByName(declared),
        casing: declared.casing,
        sortsRequestFields: true,
      },
    );
    const params = (await formatTypeModule(module)).split('\n').map((line) => line.trim());
    const models = (await listResourceLines(declared, 'models')).join('\n');

    expect(params).toContain(readPinnedLines('types/model_list_params.py', [33])[0]);
    expect(models).not.toContain('"betas": betas');
  });

  it('writes beta.files download with the Accept line first, and upload without betas in its body (A resources/beta/files.py:215-216,325@40155da)', async () => {
    const files = await listResourceLines(declared, 'beta.files');
    const accept = files.findIndex((line) => line.startsWith('extra_headers = {"Accept": '));

    expect(files[accept + 1]).toBe('extra_headers = {');
    expect(files[accept + 2]).toBe(readPinnedLines('resources/models.py', [78])[0]);
    expect(files).toContain('body = deepcopy_with_paths({"file": file}, [["file"]])');
  });

  it('writes betas after the query or body arguments, last before the tail (A resources/models.py:94-96, resources/beta/files.py:287-288@40155da)', async () => {
    const models = await listResourceLines(declared, 'models');
    const files = await listResourceLines(declared, 'beta.files');
    const [limit, betas] = readPinnedLines('resources/models.py', [94, 95]);

    expect(listLinesFrom(models, limit ?? '', 3).slice(0, 2)).toEqual([limit, betas]);
    expect(listLinesFrom(models, limit ?? '', 3)[2]).toMatch(/^# /);
    expect(listLinesFrom(files, 'file: FileTypes,', 2)).toEqual(
      readPinnedLines('resources/beta/files.py', [287, 288]),
    );
  });

  it('writes no params module, and no params link, for a method whose only params field is the header list (A has no model_retrieve_params.py or file_download_params.py; A api.md:244,541@40155da)', () => {
    const resources = [
      requireLocation(declared, 'models'),
      requireLocation(declared, 'beta.files'),
    ];
    const modules = paramsFileService
      .buildParamsModules(resources, {
        modelsByName: modelFileService.mapModelsByName(declared),
        casing: declared.casing,
        sortsRequestFields: true,
      })
      .map(({ modulePath }) => modulePath.join('/'));
    const owner = { clientPath: 'client.models', filePath: 'src/anthropic/resources/models.py' };
    const retrieve = createApiMdLineService().renderMethodLine(
      requireMethod(declared, 'models', 'retrieve'),
      owner,
      declared,
    );

    expect(modules).toEqual(
      expect.arrayContaining(['types/model_list_params', 'types/beta/file_upload_params']),
    );
    expect(modules).not.toContain('types/model_retrieve_params');
    expect(modules).not.toContain('types/beta/file_download_params');
    expect(retrieve).toContain('>retrieve</a>(model_id) -> ');
  });

  it('merges betas in a streaming implementation, after its timeout default (A resources/completions.py:387-392@40155da)', async () => {
    const betas = requireBetas(declared);
    const streaming = mapResources(declared, (resource) =>
      resource.name === 'messages'
        ? {
            ...resource,
            methods: resource.methods.map((method) => {
              const parameters = method.parameters.filter(({ wireName }) => wireName !== 'tools');
              return method.name === 'create'
                ? {
                    ...method,
                    requestDefaults: { timeoutMs: 600_000, maxRetries: null },
                    parameters: [...parameters, betas],
                  }
                : { ...method, parameters };
            }),
          }
        : resource,
    );
    const messages = await listResourceLines(streaming, 'messages');
    const pinned = readPinnedLines('resources/completions.py', range(387, 392));

    expect(listLinesFrom(messages, pinned[0] ?? '', 6)).toEqual(pinned);
    expect(messages.filter((line) => line === pinned[0])).toHaveLength(2);
  });

  it('merges betas before the resource header and the upload body (A resources/beta/files.py:312-325@40155da)', async () => {
    const withHeader = mapResources(declared, (resource) =>
      resource.name === 'files'
        ? {
            ...resource,
            defaultHeaders: [{ name: 'anthropic-beta', value: 'files-api-2025-04-14' }],
          }
        : resource,
    );
    const files = await listResourceLines(withHeader, 'beta.files');
    const merge = listLinesFrom(files, 'extra_headers = {', 6);

    expect(merge.slice(1, 4)).toEqual(readPinnedLines('resources/models.py', [78, 79, 80]));
    expect(merge[4]).toBe(readPinnedLines('resources/beta/files.py', [322])[0]);
    expect(merge[5]).toMatch(/^body = /);
  });

  it('writes the inline betas item of the parity config as a list of the union (task 480; A types/model_list_params.py:33@40155da with anthropic_beta_param.py:10)', async () => {
    const content = await formatTypeModule(
      paramsFileService.buildParamsModule(requireMethod(anthropic, 'models', 'list'), ['types'], {
        modelsByName: modelFileService.mapModelsByName(anthropic),
        casing: anthropic.casing,
        sortsRequestFields: true,
      }),
    );

    const collapsed = content.replace(/\s+/g, '');

    expect(collapsed).toContain(
      'betas:Annotated[List[Union[str,Literal["message-batches-2024-09-24",',
    );
    expect(collapsed).toContain('PropertyInfo(alias="anthropic-beta")');
    expect(describeShapes(anthropic).filter((shape) => shape.startsWith('method '))).toEqual([]);
  });

  it.each([
    [
      'a scalar header its name renames',
      (parameter: IParameterModel): IParameterModel => ({ ...parameter, type: stringType }),
    ],
    [
      'a required scalar header',
      (parameter: IParameterModel): IParameterModel => ({
        ...parameter,
        ...plainHeaderName,
        type: stringType,
        isRequired: true,
      }),
    ],
    [
      'a nullable scalar header',
      (parameter: IParameterModel): IParameterModel => ({
        ...parameter,
        ...plainHeaderName,
        type: { ...stringType, isNullable: true },
      }),
    ],
    [
      'a required header list',
      (parameter: IParameterModel): IParameterModel => ({ ...parameter, isRequired: true }),
    ],
    [
      'a header list its name does not rename',
      (parameter: IParameterModel): IParameterModel => ({
        ...parameter,
        name: 'betas',
        wireName: 'betas',
      }),
    ],
    [
      'a header list of object models',
      (parameter: IParameterModel): IParameterModel =>
        parameter.type.kind === TypeReferenceKind.array
          ? { ...parameter, type: { ...parameter.type, items: toModelReference('ModelInfo') } }
          : parameter,
    ],
  ] as const)(
    'still refuses %s, which no pinned SDK shows (a header parameter)',
    (_shape, change) => {
      const changed = mapParameters(declared, (parameter, method) =>
        method.name === 'retrieve' && parameter.wireName === 'anthropic-beta'
          ? change(parameter)
          : parameter,
      );

      expect(describeShapes(changed)).toContain(
        `method models.retrieve: parameter ${change(requireBetas(declared)).wireName}: a header parameter`,
      );
    },
  );

  it('refuses two header lists on one method, which no pinned SDK shows (UNCONFIRMED)', () => {
    const betas = requireBetas(declared);
    const resources = declared.resources.map((resource) =>
      resource.name === 'models'
        ? {
            ...resource,
            methods: resource.methods.map((method) =>
              method.name === 'retrieve'
                ? {
                    ...method,
                    parameters: [
                      ...method.parameters,
                      { ...betas, name: 'extra_betas', wireName: 'x-extra-beta' },
                    ],
                  }
                : method,
            ),
          }
        : resource,
    );

    expect(describeShapes({ ...declared, resources })).toContain(
      'method models.retrieve: two header parameters, which no pinned SDK shows',
    );
  });

  it('still refuses a header the client sends that the SDK fills as a constant, which the method itself would send', () => {
    const changed = mapParameters(declared, (parameter, method) =>
      method.name === 'retrieve' && parameter.wireName === 'anthropic-version'
        ? {
            ...parameter,
            isRequired: true,
            type: {
              kind: TypeReferenceKind.constant,
              value: '2023-06-01',
              isNullable: false,
              isNominal: false,
              isAutoFilled: true,
            },
          }
        : parameter,
    );

    expect(describeShapes(changed)).toContain(
      'method models.retrieve: parameter anthropic-version: a header parameter',
    );
  });
});

describe('an API key sent once beside its scheme, as O sends it (M5a task 478)', () => {
  let oneBusAway: ISdkModel;

  beforeAll(async () => {
    oneBusAway = await buildSurfaceModel(oneBusAwaySurface, false);
  });

  it('writes O whole: send_as_query_param repeats the scheme query key, so the scheme alone sends it, once (O _client.py:378-386@b90fe1f)', async () => {
    expect(describeShapes(oneBusAway)).toEqual([]);
    const files = await createTestPythonModule().pythonWriter.write(oneBusAway, {
      generatorVersion: stainlexVersion,
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const client = files.find(({ path }) => path === 'src/onebusaway/_client.py')?.content ?? '';
    const lines = client.split('\n').map((line) => line.trim());

    expect(lines.join('\n')).toContain(
      readPinnedLines('_client.py', range(378, 386), true).join('\n'),
    );
    expect(lines.filter((line) => line === '"key": self.api_key,')).toHaveLength(2);
  });

  it.each([
    [
      'a query parameter of another name',
      { location: OptionTransportLocation.query, name: 'token' },
    ],
    ['a header of the same name', { location: OptionTransportLocation.header, name: 'key' }],
  ] as const)(
    'still refuses a key also sent as %s (sent beside its scheme)',
    (_shape, transport) => {
      const options = oneBusAway.client.options.map((option) => ({ ...option, transport }));

      expect(describeShapes({ ...oneBusAway, client: { ...oneBusAway.client, options } })).toEqual([
        'client option api_key: sent beside its scheme',
      ]);
    },
  );
});

/**
 * Lists the integers from `first` to `last`, both included.
 *
 * @param first - the first.
 * @param last - the last.
 * @returns the integers.
 */
function range(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

/**
 * Finds A's `betas` parameter on `models.retrieve`.
 *
 * @param model - A's SDK model.
 * @returns the parameter.
 */
function requireBetas(model: ISdkModel): IParameterModel {
  const parameter = requireMethod(model, 'models', 'retrieve').parameters.find(
    ({ location, wireName }) =>
      location === ParameterLocation.header && wireName === 'anthropic-beta',
  );
  if (parameter === undefined) {
    throw new Error('models.retrieve sends anthropic-beta');
  }
  return parameter;
}
