import {
  type IMethodModel,
  type IParameterModel,
  type ISdkModel,
  ParameterLocation,
} from '@stainlex/sdk-model';
import { type IOutputFile, UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import {
  createTestResourceFileService,
  createTestTypesServices,
  withPythonPackage,
} from './python-fixture.spec-support.js';
import { RuffFormatter } from './ruff.formatter.js';

const resourceFileService = createTestResourceFileService();
const { modelFileService, pythonLayoutService } = createTestTypesServices();
const formatter = new RuffFormatter();

/** Finds a written resource of a model by name. */
function requireResource(model: ISdkModel, resourceName: string): IPythonResourceLocation {
  const location = pythonLayoutService
    .listWrittenResources(model)
    .find(({ resource }) => resource.name === resourceName);
  if (location === undefined) {
    throw new Error(`no resource ${resourceName}`);
  }
  return location;
}

/** The resource with its one method changed. */
function withMethod(
  location: IPythonResourceLocation,
  change: (method: IMethodModel) => IMethodModel,
): IPythonResourceLocation {
  return {
    ...location,
    resource: { ...location.resource, methods: location.resource.methods.map(change) },
  };
}

/** Builds and formats one resource module as the writer does, without the header. */
async function writeResource(model: ISdkModel, location: IPythonResourceLocation): Promise<string> {
  const file: IOutputFile = resourceFileService.buildResourceFile(
    model,
    location,
    modelFileService.mapModelsByName(model),
  );
  return (await formatter.format(file)).content;
}

/** Says why writing a resource throws, or `written`. */
function describeRefusal(model: ISdkModel, location: IPythonResourceLocation): string {
  try {
    resourceFileService.buildResourceFile(model, location, modelFileService.mapModelsByName(model));
  } catch (error) {
    if (error instanceof UnwritableSdkModelException) {
      return `${error.subject}: ${error.reason}`;
    }
    throw error;
  }
  return 'written';
}

describe('ResourceStreamPartsService: JSON Lines and switch-less streams (M5a task 437)', () => {
  let streaming: ISdkModel;
  let streamingDefault: ISdkModel;
  let streamingHandlers: ISdkModel;
  let basic: ISdkModel;

  beforeAll(async () => {
    const [streamingModel, defaultModel, handlersModel, basicModel] = await Promise.all([
      buildConformanceFixtureModel('streaming'),
      buildConformanceFixtureModel('streaming-default'),
      buildConformanceFixtureModel('streaming-handlers'),
      buildConformanceFixtureModel('basic'),
    ]);
    basic = basicModel;
    streaming = withPythonPackage(streamingModel, 'conformance');
    streamingDefault = withPythonPackage(defaultModel, 'conformance');
    streamingHandlers = withPythonPackage(handlersModel, 'conformance');
  });

  it('writes a JSON Lines method as A does: the decoder returned and cast to, stream=True (A messages/batches.py:278-327,581-630)', async () => {
    const content = await writeResource(streaming, requireResource(streaming, 'batches'));

    expect(content).toContain(
      '    def results(\n        self,\n        batch_id: str,\n        *,\n',
    );
    expect(content).toContain('    ) -> JSONLDecoder[BatchResult]:\n');
    expect(content).toContain('    ) -> AsyncJSONLDecoder[BatchResult]:\n');
    expect(content).toContain(
      '            cast_to=JSONLDecoder[BatchResult],\n            stream=True,\n        )\n',
    );
    expect(content).toContain(
      '        return await self._get(\n            path_template("/batches/{batch_id}/results", batch_id=batch_id),\n',
    );
    expect(content).toContain(
      '            cast_to=AsyncJSONLDecoder[BatchResult],\n            stream=True,\n        )\n',
    );
    expect(content).toContain('from .._decoders.jsonl import JSONLDecoder, AsyncJSONLDecoder\n');
    expect(content).toContain(
      '        extra_headers = {"Accept": "application/x-jsonl", **(extra_headers or {})}\n',
    );
    expect(content).toMatchSnapshot('streaming resources/batches.py');
  });

  it('writes a JSON Lines response with no streaming block the same way (F14 contract 6, MB-1)', async () => {
    const content = await writeResource(
      streamingDefault,
      requireResource(streamingDefault, 'batches'),
    );

    expect(content).toContain('    ) -> JSONLDecoder[BatchRecord]:\n');
    expect(content).toContain('            cast_to=AsyncJSONLDecoder[BatchRecord],\n');
  });

  it('writes a JSON Lines method keyword arguments; a header one stays refused, as every header parameter (A beta/messages/batches.py:356)', async () => {
    const batches = requireResource(streaming, 'batches');
    const messageModel: IParameterModel | undefined = requireResource(streaming, 'messages')
      .resource.methods.flatMap(({ parameters }) => parameters)
      .find(({ name }) => name === 'model');
    if (messageModel === undefined) {
      throw new Error('messages.create has a model parameter');
    }
    const withKeyword = (location: ParameterLocation): IPythonResourceLocation =>
      withMethod(batches, (method) => ({
        ...method,
        paramsTypeName: 'BatchResultsParams',
        parameters: [...method.parameters, { ...messageModel, location }],
      }));

    const content = await writeResource(streaming, withKeyword(ParameterLocation.query));

    expect(content).toContain('        model: str,\n');
    expect(content).toContain(
      '                query=maybe_transform({"model": model}, batch_results_params.BatchResultsParams),\n',
    );
    expect(content).toContain(
      '            cast_to=JSONLDecoder[BatchResult],\n            stream=True,\n        )\n',
    );
    expect(describeRefusal(streaming, withKeyword(ParameterLocation.header))).toBe(
      'method results: parameter model: a header parameter',
    );
  });

  it('refuses the JSON Lines shapes A does not show', () => {
    const batches = requireResource(streaming, 'batches');
    const switched = withMethod(batches, (method) => ({
      ...method,
      streaming:
        method.streaming === null ? null : { ...method.streaming, paramDiscriminator: 'stream' },
    }));
    const unconfigured = withMethod(batches, (method) => ({
      ...method,
      streaming: method.streaming === null ? null : { ...method.streaming, isConfigured: false },
    }));

    expect(describeRefusal(streaming, switched)).toBe(
      'method results: a JSON Lines stream a param switches on, which no pinned Python SDK shows',
    );
    const pagination = basic.resources
      .flatMap(({ methods }) => methods)
      .find((method) => method.pagination !== null)?.pagination;
    if (pagination === undefined) {
      throw new Error('basic has a paginated method');
    }
    const paginated = withMethod(batches, (method) => ({ ...method, pagination }));
    const withSchemes = { ...streaming, paginationSchemes: basic.paginationSchemes };

    expect(describeRefusal(withSchemes, paginated)).toBe('method results: a paginated stream');
    expect(describeRefusal(streaming, unconfigured)).toBe(
      'method results: a JSON Lines response with no streaming block beside on_event rules that change how its lines are read',
    );
  });

  it('keeps refusing a stream no param switches on, re-owned on F22', () => {
    expect(describeRefusal(streamingDefault, requireResource(streamingDefault, 'events'))).toBe(
      'method tail: a stream no param switches on, which no pinned Python SDK shows',
    );
    expect(describeRefusal(streamingHandlers, requireResource(streamingHandlers, 'events'))).toBe(
      'method stream: a stream no param switches on, which no pinned Python SDK shows',
    );
  });
});
