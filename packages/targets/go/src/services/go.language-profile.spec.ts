import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { ArtefactKind, ReadmeSectionKind, UnwritableSdkModelException } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';

/** The conformance client-core fixture, whose model the api.md member is handed. */
const clientCoreDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/client-core/', import.meta.url),
);

/** The streaming-jsonl fixture: one resource, `batches`, whose only method always streams, and one model. */
const streamingJsonlDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/streaming-jsonl/', import.meta.url),
);

const { yamlSourceService } = createSourcePositionsModule();
const { modelNamingService } = createSdkModelModule(
  createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
  createConfigModule(yamlSourceService),
);
const { languageProfile } = createGoModule(modelNamingService).goWriter;

describe('GoLanguageProfile (M4 task 326)', () => {
  it('takes an option name the runtime RequestConfig or option package already has', () => {
    expect(languageProfile.isClientOptionNameFree('max_retries', [])).toBe(false);
    expect(languageProfile.isClientOptionNameFree('http_client', [])).toBe(false);
    expect(languageProfile.isClientOptionNameFree('debug_log', [])).toBe(false);
    expect(languageProfile.isClientOptionNameFree('execute', [])).toBe(false);
    expect(languageProfile.isClientOptionNameFree('clone', [])).toBe(false);
  });

  it('leaves any other option name free, whatever the schemes, since no scheme helper is written', () => {
    expect(languageProfile.isClientOptionNameFree('region', ['BearerAuth'])).toBe(true);
    expect(languageProfile.isClientOptionNameFree('api_key', [])).toBe(true);
  });

  it('is given the licence, the README, api.md, .stats.yml and the mock spec, the rest owned by F23 (M5)', () => {
    expect(languageProfile.artefactSupport).toEqual({
      writtenArtefacts: [
        ArtefactKind.license,
        ArtefactKind.readme,
        ArtefactKind.apiMd,
        ArtefactKind.stats,
        ArtefactKind.mockSpec,
      ],
      owner: 'F23 (M5)',
    });
  });

  it("plans H's, K's and O's README sections and refuses the members that render a call", async () => {
    const model = await buildFixtureModel(clientCoreDirectory, ['go']);
    expect(languageProfile.codeFenceLanguage).toBe('go');
    expect(languageProfile.hasApiMdTitle).toBe(false);
    expect(languageProfile.readmeSectionPlan.slice(0, 5)).toEqual([
      ReadmeSectionKind.introduction,
      ReadmeSectionKind.attribution,
      ReadmeSectionKind.installation,
      ReadmeSectionKind.requirements,
      ReadmeSectionKind.usage,
    ]);
    expect(() => languageProfile.renderClientConstruction('client', 'Acme', [])).toThrow(
      UnwritableSdkModelException,
    );
    expect(() => languageProfile.renderEnvironmentRead('ACME_API_KEY')).toThrow(
      UnwritableSdkModelException,
    );
    expect(() => languageProfile.renderParamsObject([])).toThrow(UnwritableSdkModelException);
    expect(() => languageProfile.renderIteration('card', 'iter')).toThrow(
      UnwritableSdkModelException,
    );
    expect(() => languageProfile.renderAsyncIteration('card', 'iter')).toThrow(
      UnwritableSdkModelException,
    );
    expect(() => languageProfile.renderApiMdTypes('client.go', ['Card'], model)).toThrow(
      UnwritableSdkModelException,
    );
  });

  describe('api.md groups of stream-only resources', () => {
    it('lists a resource whose only method streams when it declares a model, so its group has types', async () => {
      const model = await buildFixtureModel(streamingJsonlDirectory, ['go']);
      expect(languageProfile.listWrittenResources(model).map(({ className }) => className)).toEqual(
        ['BatchService'],
      );
    });

    it('leaves out a resource whose methods all stream and which declares no model, so no group is a bare heading', async () => {
      const model = await buildFixtureModel(streamingJsonlDirectory, ['go']);
      expect(languageProfile.listWrittenResources({ ...model, models: [] })).toEqual([]);
    });
  });
});
