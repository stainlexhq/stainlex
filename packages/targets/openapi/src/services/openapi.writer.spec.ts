import type { IOpenApiPublicationModel, ISdkModel } from '@stainlex/sdk-model';
import type { ITargetWriterContext } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { CodeSampleSdkJsonMissingException } from '../exceptions/code-sample-sdk-json-missing.exception.js';
import { OpenApiPublicationMissingException } from '../exceptions/openapi-publication-missing.exception.js';
import { createOpenApiModule } from '../openapi.module.js';

const context: ITargetWriterContext = {
  generatorVersion: '0.0.0-test',
  dependencyReleases: new Map(),
  sdkJson: null,
};

/** A model that publishes one line of YAML for the given docs tools. */
function modelWith(providers: readonly string[]): ISdkModel {
  const openapiPublication: IOpenApiPublicationModel = {
    sourceDocument: { path: 'openapi.yml', text: 'openapi: 3.1.0\n' },
    untransformedDocument: { openapi: '3.1.0' },
    transformedDocument: { openapi: '3.1.0' },
    exactNumbers: [],
    files: [],
    hasTransforms: false,
    codeSamples: { providers, languages: [] },
  };
  return {
    openapiPublication,
    client: { methods: [] },
    resources: [],
  } as unknown as ISdkModel;
}

describe('OpenApiWriter (F32, F36; M20 tasks 1556 and 1557)', () => {
  const { openApiWriter } = createOpenApiModule();

  it('asks for SDKJSON only when there are code samples to write', () => {
    expect(openApiWriter.isSdkJsonNeeded(modelWith(['mintlify']))).toBe(true);
    expect(openApiWriter.isSdkJsonNeeded(modelWith([]))).toBe(false);
    expect(openApiWriter.isSdkJsonNeeded(modelWith(['docusaurus']))).toBe(false);
  });

  it('writes no code sample file when every docs tool is off, and says so', async () => {
    const model = modelWith([]);

    expect((await openApiWriter.write(model, context)).map(({ path }) => path)).toEqual([
      'openapi.yml',
    ]);
    expect(openApiWriter.inspect(model)).toMatchObject({
      shapes: [],
      warnings: [{ code: 'Docs/CodeSamplesNotWritten', severity: 'note' }],
    });
  });

  it('says that a spec of several files is published as one', () => {
    const model = modelWith(['mintlify']);
    const { openapiPublication } = model;
    const severalFiles = {
      ...model,
      openapiPublication: openapiPublication && { ...openapiPublication, sourceDocument: null },
    };

    expect(openApiWriter.inspect(model).warnings).toEqual([]);
    expect(openApiWriter.inspect(severalFiles).warnings).toMatchObject([
      { code: 'Docs/SpecBundled', severity: 'note' },
    ]);
  });

  it('refuses to run without what core must give it', () => {
    const emptyModel = { openapiPublication: null } as unknown as ISdkModel;

    expect(() => openApiWriter.write(modelWith(['mintlify']), context)).toThrow(
      CodeSampleSdkJsonMissingException,
    );
    expect(() => openApiWriter.write(emptyModel, context)).toThrow(
      OpenApiPublicationMissingException,
    );
  });
});
