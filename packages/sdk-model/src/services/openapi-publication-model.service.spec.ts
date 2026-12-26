import type { IStainlessConfig } from '@stainlex/config';
import type { ISpecSourceFile } from '@stainlex/openapi';
import { describe, expect, it } from 'vitest';

import { OpenApiPublicationModelService } from './openapi-publication-model.service.js';

/** The publication model the OpenAPI target's writer reads (F32, F36; M20 task 1547). */
describe('OpenApiPublicationModelService', () => {
  const service = new OpenApiPublicationModelService();
  const sourceFile: ISpecSourceFile = {
    path: 'openapi.yml',
    rawBytes: new TextEncoder().encode('openapi: 3.1.0\n'),
    isRemote: false,
  };

  const documents = {
    untransformedDocument: { openapi: '3.1.0' },
    bundledDocument: { openapi: '3.1.0', 'x-added': true },
  };

  /** Builds a config with the given `openapi` and `targets.openapi` sections. */
  function configWith(sections: Pick<IStainlessConfig, 'openapi' | 'targets'>): IStainlessConfig {
    return { organization: { name: 'acme' }, ...sections };
  }

  it('is null when targets.openapi is absent or skipped', () => {
    const spec = { ...documents, sourceFiles: [sourceFile] };

    expect(service.buildPublication(configWith({ targets: {} }), spec)).toBeNull();
    expect(
      service.buildPublication(configWith({ targets: { openapi: { skip: true } } }), spec),
    ).toBeNull();
  });

  it('carries the input spec, the custom files and the code sample settings in config order', () => {
    const config = configWith({
      openapi: {
        code_samples: { readme: true, 'bump.sh': false, mintlify: true },
        code_sample_languages: { python: false, curl: true },
      },
      targets: {
        openapi: {
          options: {
            files: { 'docs.yml': { with: ['code-samples', 'transforms'] }, 'plain.yml': {} },
          },
        },
      },
    });

    expect(service.buildPublication(config, { ...documents, sourceFiles: [sourceFile] })).toEqual({
      sourceDocument: { path: 'openapi.yml', text: 'openapi: 3.1.0\n' },
      untransformedDocument: documents.untransformedDocument,
      transformedDocument: documents.bundledDocument,
      exactNumbers: [],
      files: [
        { fileName: 'docs.yml', hasTransforms: true, hasCodeSamples: true },
        { fileName: 'plain.yml', hasTransforms: false, hasCodeSamples: false },
      ],
      hasTransforms: false,
      codeSamples: {
        providers: ['readme', 'mintlify'],
        languages: [
          { language: 'python', isEnabled: false },
          { language: 'curl', isEnabled: true },
        ],
      },
    });
  });

  it('reads one provider name, and has no samples when code_samples is not set', () => {
    const targets = { openapi: {} };
    const spec = { ...documents, sourceFiles: [sourceFile] };

    expect(
      service.buildPublication(configWith({ openapi: { code_samples: 'mintlify' }, targets }), spec)
        ?.codeSamples,
    ).toEqual({ providers: ['mintlify'], languages: [] });
    expect(service.buildPublication(configWith({ targets }), spec)?.codeSamples).toBeNull();
  });

  it('keeps a byte-order mark, so the input spec is written unchanged', () => {
    const rawBytes = new Uint8Array([0xef, 0xbb, 0xbf, ...sourceFile.rawBytes]);
    const publication = service.buildPublication(configWith({ targets: { openapi: {} } }), {
      ...documents,
      sourceFiles: [{ ...sourceFile, rawBytes }],
    });

    expect(new TextEncoder().encode(publication?.sourceDocument?.text)).toEqual(rawBytes);
  });

  it('has no source document when the spec was read from several files', () => {
    const publication = service.buildPublication(configWith({ targets: { openapi: {} } }), {
      ...documents,
      sourceFiles: [sourceFile, { ...sourceFile, path: 'schemas.yml' }],
    });

    expect(publication?.sourceDocument).toBeNull();
  });

  it('lists the numbers of every file that a double cannot hold, with their digits', () => {
    const toFile = (path: string, text: string): ISpecSourceFile => ({
      ...sourceFile,
      path,
      rawBytes: new TextEncoder().encode(text),
    });
    const publication = service.buildPublication(configWith({ targets: { openapi: {} } }), {
      ...documents,
      sourceFiles: [
        toFile('openapi.yml', 'maximum: 9223372036854775807\nminimum: -9007199254740991\n'),
        toFile('schemas.json', '{"multipleOf":0.12345678901234567890,"id":"2020-01-01T00:00:00"}'),
      ],
    });

    expect(publication?.exactNumbers).toEqual([
      { value: Number('9223372036854775807'), text: '9223372036854775807' },
      { value: Number('0.12345678901234567890'), text: '0.12345678901234567890' },
    ]);
  });
});
