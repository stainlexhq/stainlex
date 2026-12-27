import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import {
  createSdkModelModule,
  ModelNamingService,
  PaginationKind,
  ParameterLocation,
  PrimitiveKind,
  type IClientOptionModel,
  type IPaginationSchemeModel,
  type ISdkModel,
} from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { beforeAll, describe, expect, it } from 'vitest';

import { ClientBaseTemplateService } from './client-base-template.service.js';
import { ClientCoreTestFileService } from './client-core-test-file.service.js';
import { RuntimeFilesService } from './runtime-files.service.js';
import { testValueService } from './test-value.spec-support.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/acme/m0/', import.meta.url),
);

/**
 * Builds the SDK model of the acme M0 fixture through the real pipeline.
 *
 * @returns the fixture's SDK model.
 */
async function loadAcmeModel(): Promise<ISdkModel> {
  const { yamlSourceService } = createSourcePositionsModule();
  const configModule = createConfigModule(yamlSourceService);
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureDirectory, 'stainlex.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureDirectory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the acme M0 fixture did not load');
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: [], generatedTargets: [] },
      reservedTypeNames: [],
    },
    collector,
  );
}

/**
 * Returns the model with its client's options replaced, and its environments if given.
 *
 * @param model - the model to copy.
 * @param options - the client's options.
 * @param environments - the client's environments; the model's own when omitted.
 * @returns the changed copy.
 */
function withClient(
  model: ISdkModel,
  options: readonly IClientOptionModel[],
  environments: ISdkModel['client']['environments'] = model.client.environments,
): ISdkModel {
  return { ...model, client: { ...model.client, options, environments } };
}

/** A pagination scheme: the SDK is paginated when the model holds any. */
const singlePageScheme: IPaginationSchemeModel = {
  name: 'single_page',
  kind: PaginationKind.fakePage,
  description: null,
  paramLocation: ParameterLocation.query,
  continuesOnEmptyItems: false,
  requestProperties: [],
  responseProperties: [],
};

describe('ClientCoreTestFileService', () => {
  const runtimeFilesService = new RuntimeFilesService();
  const service = new ClientCoreTestFileService(
    new ClientBaseTemplateService([], runtimeFilesService),
    runtimeFilesService,
    testValueService,
    new TypeScriptNamingService(new ModelNamingService()),
  );
  let model: ISdkModel;
  let apiKeyOption: IClientOptionModel;

  beforeAll(async () => {
    model = await loadAcmeModel();
    const [firstOption] = model.client.options;
    if (firstOption === undefined) {
      throw new Error('the acme M0 fixture has no client option');
    }
    apiKeyOption = firstOption;
  });

  it('writes the client-core tests of an unpaginated SDK with no idempotency header, in path order', async () => {
    const files = await service.buildTestFiles(model);

    expect(files.map(({ path }) => path)).toEqual([
      'tests/buildHeaders.test.ts',
      'tests/index.test.ts',
      'tests/retries.test.ts',
      'tests/stringifyQuery.test.ts',
    ]);
  });

  it('an unpaginated SDK has no pagination unit test', async () => {
    const files = await service.buildTestFiles(model);

    expect(files.map(({ path }) => path)).not.toContain('tests/pagination.test.ts');
  });

  it('a paginated SDK has the pagination helper test, with the client imported by its package', async () => {
    const files = await service.buildTestFiles({
      ...model,
      paginationSchemes: [singlePageScheme],
    });
    const paginationTest = files.find(({ path }) => path === 'tests/pagination.test.ts');

    expect(paginationTest?.content).toContain("import Acme from 'acme';");
    expect(paginationTest?.content).toContain('AbstractPage');
  });

  it('an SDK with no idempotency header has no idempotency unit test', async () => {
    const files = await service.buildTestFiles(model);

    expect(files.map(({ path }) => path)).not.toContain('tests/idempotency.test.ts');
  });

  it('an SDK with an idempotency header has the idempotency test, naming that header', async () => {
    const files = await service.buildTestFiles({
      ...model,
      client: { ...model.client, idempotencyHeader: 'Idempotency-Key' },
    });
    const idempotencyTest = files.find(({ path }) => path === 'tests/idempotency.test.ts');

    expect(idempotencyTest?.content).toContain('const idempotencyHeader = "Idempotency-Key";');
    expect(idempotencyTest?.content).toContain("import Acme from 'acme';");
  });

  it('writes the log variable into the environment variables fill of index.test.ts', async () => {
    const content = await buildIndexTest(model);

    expect(content).toContain('const logVariableName = "ACME_LOG";');
  });

  it('sets the required options in every test that builds a client', async () => {
    const files = await service.buildTestFiles({ ...model, paginationSchemes: [singlePageScheme] });

    for (const path of [
      'tests/index.test.ts',
      'tests/retries.test.ts',
      'tests/pagination.test.ts',
    ]) {
      expect(files.find((file) => file.path === path)?.content, path).toContain(
        "apiKey: 'My API Key',",
      );
    }
  });

  it('retries.test.ts pins the first retry to X-Stainless-Retry-Count 1 and a timeout to its error', async () => {
    const files = await service.buildTestFiles(model);
    const retriesTest = files.find(({ path }) => path === 'tests/retries.test.ts');

    expect(retriesTest?.content).toContain(
      'a 503 then 200 is retried once with X-Stainless-Retry-Count 1',
    );
    expect(retriesTest?.content).toContain('APIConnectionTimeoutError');
  });

  it('retries.test.ts leaves Math.random unstubbed, so an error stack mapped through a large source map does not overflow (task 138)', async () => {
    const files = await service.buildTestFiles(model);
    const retriesTest = files.find(({ path }) => path === 'tests/retries.test.ts');

    // A constant Math.random drives source-map's quick-sort to its worst case: on Cloudflare's 1 MB
    // client.ts, every test that throws failed with "Maximum call stack size exceeded".
    expect(retriesTest?.content).not.toContain("spyOn(Math, 'random')");
  });

  it('a filled template holds no @stainlex-slot marker', async () => {
    const files = await service.buildTestFiles(model);

    for (const { content } of files) {
      expect(content).not.toContain('@stainlex-slot');
    }
  });

  it('two builds give identical bytes', async () => {
    expect(await service.buildTestFiles(model)).toEqual(await service.buildTestFiles(model));
  });

  it('imports the client by the package name and renames the placeholders', async () => {
    const content = await buildIndexTest(model);

    expect(content).toContain("import Acme from 'acme';");
    expect(content).toContain('AcmeError');
    expect(content).not.toContain('StainlexClient');
    expect(content).not.toContain('StainlexError');
  });

  it('sets the required options with the sample values the endpoint tests use', async () => {
    const content = await buildIndexTest(model);

    expect(content).toContain("apiKey: 'My API Key',");
  });

  it('writes the base URL variable, the environments and the option cases of the acme client', async () => {
    const content = await buildIndexTest(model);

    expect(content).toContain('variableName: "ACME_BASE_URL", isRequired: false');
    expect(content).toContain('baseURL: "https://api.acme.example"');
    // One environment has no `environment` option to select it (H-M7 10).
    expect(content).toContain(
      '{ options: {}, baseURL: "https://api.acme.example", isDefault: true }',
    );
    expect(content).toContain('variableName: "ACME_API_KEY"');
    expect(content).toContain('isRequired: true');
    expect(content).toContain('readOption: (client) => client.apiKey');
  });

  it('writes no environment case and a required base URL for a client with no environments', async () => {
    const content = await buildIndexTest(withClient(model, model.client.options, []));

    expect(content).toContain('variableName: "ACME_BASE_URL", isRequired: true');
    expect(content).toContain('const environmentCases: IEnvironmentCase[] = [];');
  });

  it('leaves out an environment whose URL needs a server variable', async () => {
    const content = await buildIndexTest(
      withClient(model, model.client.options, [
        { name: 'regional', baseUrl: 'https://{region}.acme.example' },
        { name: 'production', baseUrl: 'https://api.acme.example' },
      ]),
    );

    expect(content).not.toContain('regional');
    expect(content).toContain('options: { environment: "production" }');
    expect(content).toContain('isDefault: false');
  });

  it('writes no option case for an option with a default that reads no variable', async () => {
    const content = await buildIndexTest(
      withClient(model, [{ ...apiKeyOption, environmentVariable: null, defaultValue: 'fallback' }]),
    );

    expect(content).toContain('const optionCases: IOptionCase[] = [];');
  });

  it('writes a case that is not required for an option with a default that reads a variable', async () => {
    const content = await buildIndexTest(
      withClient(model, [{ ...apiKeyOption, defaultValue: 'fallback' }]),
    );

    expect(content).toContain('isRequired: false');
    expect(content).toContain('variableName: "ACME_API_KEY"');
  });

  it('writes an option case only for a string option', async () => {
    const content = await buildIndexTest(
      withClient(model, [
        {
          ...apiKeyOption,
          name: 'retry_budget',
          type: PrimitiveKind.integer,
          environmentVariable: 'ACME_BUDGET',
        },
      ]),
    );

    expect(content).not.toContain('ACME_BUDGET');
    expect(content).toContain('const optionCases: IOptionCase[] = [];');
  });

  it('fills buildHeaders.test.ts with no slot and no change', async () => {
    const files = await service.buildTestFiles(model);
    const headersTest = files.find(({ path }) => path === 'tests/buildHeaders.test.ts');

    expect(headersTest?.content).toContain("describe('buildHeaders'");
    expect(headersTest?.content).toContain("'../src/internal/headers'");
  });

  it('refuses a model with no TypeScript package name', async () => {
    await expect(service.buildTestFiles({ ...model, targetPackages: [] })).rejects.toThrow(
      /no package name to import/,
    );
  });

  /** Builds the files and returns the content of `tests/index.test.ts`. */
  async function buildIndexTest(sdkModel: ISdkModel): Promise<string> {
    const files = await service.buildTestFiles(sdkModel);
    const indexTest = files.find(({ path }) => path === 'tests/index.test.ts');
    if (indexTest === undefined) {
      throw new Error('tests/index.test.ts was not written');
    }
    return indexTest.content;
  }
});
