import type { IOpenApiPublicationModel, ISdkModel } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { CodeSampleFindingService } from './code-sample-finding.service.js';
import { CodeSampleSettingsService } from './code-sample-settings.service.js';

const service = new CodeSampleFindingService(new CodeSampleSettingsService());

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

/** The parts of a model the findings read: Python is the one enabled SDK target. */
const model = {
  typescriptTarget: null,
  pythonTarget: {},
  goTarget: null,
} as unknown as ISdkModel;

describe('CodeSampleFindingService (F36, M20 task 1557)', () => {
  it('says which settings give no samples', () => {
    const findUnwritten = (publication: IOpenApiPublicationModel): Array<[string, string]> =>
      service
        .listFindings(model, publication)
        .map(({ severity = 'warning', description }) => [severity, description]);

    expect(findUnwritten(publicationWith(['mintlify'], { python: true, curl: true }))).toEqual([]);
    expect(findUnwritten(publicationWith([]))).toEqual([
      ['note', 'openapi.code_samples turns every docs tool off, so no code samples are written'],
    ]);
    expect(findUnwritten(publicationWith(['docusaurus'], { rust: true, java: false }))).toEqual([
      [
        'warning',
        "openapi.code_samples names 'docusaurus', which is none of mintlify, redocly, bump.sh, gitbook, x-codeSamples, readme and stainless, so no samples are written for it",
      ],
      [
        'warning',
        "openapi.code_sample_languages turns 'rust' on, but the config enables no SDK target that writes samples in it",
      ],
    ]);
    expect(
      findUnwritten({
        ...publicationWith([]),
        codeSamples: null,
        files: [{ fileName: 'docs.yml', hasTransforms: false, hasCodeSamples: true }],
      }),
    ).toEqual([
      [
        'warning',
        "the file 'docs.yml' asks for code-samples, but openapi.code_samples names no docs tool, so it has none",
      ],
    ]);
  });
});
