import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { ArtefactKind, ReadmeSectionKind, UnwritableSdkModelException } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { goTakenModelNames } from '../constants/go-taken-model-names.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';
import { GoRuntimeFilesService } from './go-runtime-files.service.js';
import { GoSourceService } from './go-source.service.js';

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

  it('takes the name of every type and function an SDK declares in its root package, on both surfaces', () => {
    const goSourceService = new GoSourceService();
    const runtimeFiles = new GoRuntimeFilesService(goSourceService);
    const declared = [GoSurface.v1, GoSurface.v2].flatMap((surface) =>
      runtimeFiles.listRootDeclaredNames(surface),
    );
    const exported = declared.filter((name) => /^[A-Z]/.test(name));

    expect([...goTakenModelNames]).toEqual(expect.arrayContaining(exported));
    expect(languageProfile.isModelNameFree?.('Error')).toBe(false);
    expect(languageProfile.isModelNameFree?.('ErrorModel')).toBe(true);
  });

  it('is given the organisation files, the licence, the README, api.md, .stats.yml, the breaking-change workflow and the mock spec, the rest owned by F23 (M5)', () => {
    expect(languageProfile.artefactSupport).toEqual({
      writtenArtefacts: [
        ArtefactKind.organisationFiles,
        ArtefactKind.license,
        ArtefactKind.readme,
        ArtefactKind.apiMd,
        ArtefactKind.stats,
        ArtefactKind.breakingChangeWorkflow,
        ArtefactKind.mockSpec,
      ],
      owner: 'F23 (M5)',
    });
  });

  it('writes a CONTRIBUTING.md naming the client and the scripts the writer writes', async () => {
    const model = await buildFixtureModel(clientCoreDirectory, ['go']);
    const guide = languageProfile.renderContributingGuide?.(model);

    expect(guide).toBe(
      [
        `# Contributing to the ${model.client.className} Go library`,
        '',
        '## Setting up',
        '',
        'Install Go, clone the repository, then run the bootstrap script from its root:',
        '',
        '```sh',
        './scripts/bootstrap',
        '```',
        '',
        '## Scripts',
        '',
        'Run these from the repository root:',
        '',
        '- `./scripts/bootstrap` tidies the module and installs its dependencies.',
        '- `./scripts/format` formats the code with `gofmt -s -w .`.',
        '- `./scripts/lint` builds every package and checks that every test compiles.',
        '- `./scripts/mock` starts the mock server on its own.',
        '- `./scripts/test` runs `go test ./...` against a mock server, starting one if `TEST_API_BASE_URL` is not set.',
        '',
        '## Adding your own code',
        '',
        'Most of this repository is generated from the API description, and a regeneration overwrites it. Put hand-written code in the `lib/` directory rather than editing generated files.',
        '',
      ].join('\n'),
    );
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

  it('says which guessed names an SDK can have (review M4)', () => {
    expect(languageProfile.isClientNameWritable('123 Go!')).toBe(true);
    expect(languageProfile.isPackageNameWritable('accounts')).toBe(true);
    for (const name of ['go', 'type', 'range', 'internal', 'context', 'option', 'client', '1x']) {
      expect(languageProfile.isPackageNameWritable(name), name).toBe(false);
    }
  });
});
