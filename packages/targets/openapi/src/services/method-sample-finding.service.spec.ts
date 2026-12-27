import {
  HttpMethod,
  type IJsonObject,
  type IMethodModel,
  type IOpenApiPublicationModel,
  type IOpenApiPublishedFileModel,
  type ISdkModel,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { CodeSampleFieldService } from './code-sample-field.service.js';
import { CodeSampleSettingsService } from './code-sample-settings.service.js';
import { MethodSampleFindingService } from './method-sample-finding.service.js';

const service = new MethodSampleFindingService(
  new CodeSampleSettingsService(),
  new CodeSampleFieldService(),
);

const sampledFile: IOpenApiPublishedFileModel = {
  fileName: 'docs.yml',
  hasTransforms: false,
  hasCodeSamples: true,
};

/** A method that calls `get <path>`. */
function methodAt(path: string, overrides: Partial<IMethodModel> = {}): Partial<IMethodModel> {
  return {
    name: path.slice(1),
    httpMethod: HttpMethod.get,
    path,
    isDocumented: true,
    excludedTargets: [],
    snippets: [],
    ...overrides,
  };
}

/** Lists the findings of a Python SDK's methods over one spec, each as its severity and message. */
function findLeftOut(
  methods: ReadonlyArray<Partial<IMethodModel>>,
  paths: IJsonObject,
  overrides: Partial<IOpenApiPublicationModel> = {},
  files: readonly IOpenApiPublishedFileModel[] = [sampledFile],
): ReadonlyArray<readonly [string | undefined, string]> {
  const model = {
    typescriptTarget: null,
    pythonTarget: {},
    goTarget: null,
    client: { methods: [] },
    resources: [{ name: 'pets', isDocumented: true, methods, subresources: [] }],
  } as unknown as ISdkModel;
  const publication: IOpenApiPublicationModel = {
    sourceDocument: null,
    untransformedDocument: { paths },
    transformedDocument: { paths },
    exactNumbers: [],
    files: [],
    hasTransforms: false,
    codeSamples: { providers: ['mintlify'], languages: [] },
    ...overrides,
  };
  return service
    .listFindings(model, publication, files)
    .map(({ severity, description }) => [severity, description]);
}

describe('MethodSampleFindingService (F36, M20 task 1557)', () => {
  it('says nothing when every method gets its samples', () => {
    const paths = { '/a': { get: { 'x-codeSamples': [{ lang: 'Ruby', source: 'r' }] } } };

    expect(findLeftOut([methodAt('/a')], paths)).toEqual([]);
    expect(findLeftOut([methodAt('/a', { excludedTargets: ['openapi'] })], paths, {}, [])).toEqual(
      [],
    );
  });

  it('counts the methods that skip the target, but none that has no sample at all', () => {
    const methods = [
      methodAt('/a', { excludedTargets: ['openapi'] }),
      methodAt('/b', { excludedTargets: ['python', 'openapi'] }),
      methodAt('/c', { excludedTargets: ['openapi'], isDocumented: false }),
    ];

    expect(findLeftOut(methods, {})).toEqual([
      ['note', 'no code samples are written for 1 method, because skip or only leaves out openapi'],
    ]);
  });

  it('counts the methods whose operation only the transforms give', () => {
    const transformed = {
      hasTransforms: true,
      transformedDocument: { paths: { '/a': { get: {} }, '/b': { get: {} } } },
    };
    const methods = [methodAt('/a'), methodAt('/b')];

    expect(
      findLeftOut(methods, { '/old': { get: {} } }, transformed, [
        sampledFile,
        { fileName: 'both.yml', hasTransforms: true, hasCodeSamples: true },
      ]),
    ).toEqual([
      [
        'note',
        "'docs.yml' has no code samples for 2 methods, because it is the spec before openapi.transforms, which add or move their operations; a file listed with [code-samples, transforms] has them",
      ],
    ]);
  });

  it('counts the operations whose hand-written sample stands in place of another text', () => {
    const paths = {
      '/a': { get: { 'x-codeSamples': [{ lang: 'python', source: 'requests.get()' }] } },
      '/b': { get: { '<<': { 'x-code-samples': [{ lang: 'Python', source: 'mine' }] } } },
      '/c': { get: { 'x-codeSamples': [{ lang: 'Python', source: 'mine' }] } },
    };
    const methods = [
      methodAt('/a'),
      methodAt('/b'),
      methodAt('/c', { snippets: [{ target: 'python', code: 'mine' }] }),
    ];

    expect(findLeftOut(methods, paths)).toEqual([
      [
        'note',
        "'docs.yml' keeps the hand-written samples of 2 operations in place of the SDK samples in the same language",
      ],
    ]);
  });

  it('warns of a sample field nothing can be added to', () => {
    const paths = {
      '/a': { get: { 'x-codeSamples': 'none', 'x-readme': [], 'x-stainless-snippets': 1 } },
    };

    for (const provider of ['mintlify', 'readme', 'stainless']) {
      expect(
        findLeftOut([methodAt('/a')], paths, {
          codeSamples: { providers: [provider], languages: [] },
        }),
      ).toEqual([
        [
          'warning',
          "'docs.yml' lacks code samples on 1 operation, because the spec's own sample field there is not the list or mapping the docs tool reads",
        ],
      ]);
    }
  });
});
