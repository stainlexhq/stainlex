import {
  HttpMethod,
  type IMethodModel,
  type IOpenApiPublicationModel,
  type IResourceModel,
  type ISdkModel,
} from '@stainlex/sdk-model';
import type { ISdkJson } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';
import { CodeSampleSettingsService } from './code-sample-settings.service.js';

const service = new CodeSampleSettingsService();

/** A publication whose config names these providers and languages. */
function publicationWith(
  providers: readonly string[],
  languages: Readonly<Record<string, boolean>> = {},
): IOpenApiPublicationModel {
  return {
    sourceDocument: null,
    untransformedDocument: {},
    transformedDocument: {},
    exactNumbers: [],
    files: [],
    hasTransforms: false,
    codeSamples: {
      providers,
      languages: Object.entries(languages).map(([language, isEnabled]) => ({
        language,
        isEnabled,
      })),
    },
  };
}

/** The parts of a model the settings read: its methods, on the client. */
function modelWith(methods: ReadonlyArray<Partial<IMethodModel>>): ISdkModel {
  return {
    client: { methods: methods.map((method) => ({ isDocumented: true, ...method })) },
    resources: [],
  } as unknown as ISdkModel;
}

const sdkJson = {
  docs: { languages: ['typescript', 'python', 'http'] },
  snippets: {
    'typescript.default': {},
    'python.default': {},
    'http.curl': {},
    'http.powershell': {},
  },
} as unknown as ISdkJson;

/** The languages written for a `code_sample_languages` setting. */
function resolveLanguages(languages: Readonly<Record<string, boolean>>): readonly string[] {
  return service.resolveSettings(modelWith([]), publicationWith(['readme'], languages), sdkJson)
    .languages;
}

describe('CodeSampleSettingsService (F36, M20 task 1557)', () => {
  it('names one field for every provider that reads x-codeSamples', () => {
    expect(
      service.listProviders(
        publicationWith(['mintlify', 'redocly', 'bump.sh', 'gitbook', 'x-codeSamples', 'other']),
      ),
    ).toEqual([CodeSampleProvider.xCodeSamples]);
    expect(service.listProviders(publicationWith(['stainless', 'readme', 'gitbook']))).toEqual([
      CodeSampleProvider.stainless,
      CodeSampleProvider.readme,
      CodeSampleProvider.xCodeSamples,
    ]);
  });

  it('adds curl only when code_sample_languages turns it on', () => {
    expect(resolveLanguages({})).toEqual(['typescript', 'python']);
    expect(resolveLanguages({ curl: true })).toEqual(['typescript', 'python', 'curl']);
  });

  it('turns an SDK language off by either of its names', () => {
    expect(resolveLanguages({ node: false })).toEqual(['python']);
    expect(resolveLanguages({ python: false })).toEqual(['typescript']);
  });

  it('reads http as both raw HTTP languages, and lets a key for one win', () => {
    const sdkLanguages = ['typescript', 'python'];

    expect(resolveLanguages({ http: true })).toEqual([...sdkLanguages, 'curl', 'powershell']);
    expect(resolveLanguages({ http: true, powershell: false })).toEqual([...sdkLanguages, 'curl']);
    expect(resolveLanguages({ http: false, curl: true })).toEqual([...sdkLanguages, 'curl']);
  });

  it('lists the endpoints whose every method skips http', () => {
    const model = modelWith([
      { httpMethod: HttpMethod.get, path: '/a', excludedTargets: ['http'] },
      { httpMethod: HttpMethod.get, path: '/b', excludedTargets: ['http'] },
      { httpMethod: HttpMethod.get, path: '/b', excludedTargets: ['python'] },
    ]);

    expect(
      service.resolveSettings(model, publicationWith(['readme']), sdkJson).endpointsWithoutHttp,
    ).toEqual(new Set(['get /a']));
  });

  it('names the methods that skip the target by their resources', () => {
    const list = { name: 'list', excludedTargets: ['openapi'], isDocumented: true };
    const toResource = (
      name: string,
      subresources: ReadonlyArray<Partial<IResourceModel>>,
    ): Partial<IResourceModel> =>
      ({ name, isDocumented: true, methods: [list], subresources }) as Partial<IResourceModel>;
    const model = {
      client: { methods: [list, { ...list, name: 'kept', excludedTargets: ['http'] }] },
      resources: [toResource('pets', [toResource('toys', [])])],
    } as unknown as ISdkModel;

    expect(
      service.resolveSettings(model, publicationWith(['readme']), sdkJson).skippedMethodPaths,
    ).toEqual(new Set(['$client.list', 'pets.list', 'pets.toys.list']));
  });
});
