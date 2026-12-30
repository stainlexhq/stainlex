import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createBootstrapModule } from '@stainlex/bootstrap';
import { configSchemaModeline, createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { GitRepositoryService } from '@stainlex/repo';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { ImportSource } from '../enums/import-source.enum.js';
import { ImportConfigUndiscoverableException } from '../exceptions/import-config-undiscoverable.exception.js';
import type { IImportPipelineRequest } from '../interfaces/i-import-pipeline-request.js';
import { createImportPipelineParts } from '../importer.wiring.js';
import type { IConfigImporter } from '../ports/config-importer.port.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';
import { ImportDetectionService } from './import-detection.service.js';
import { ImportPipelineService } from './import-pipeline.service.js';
import { PosixUndoShell } from './posix.undo-shell.js';

const mintlifyFixture = fileURLToPath(
  new URL('../../../../test/fixtures/import/mintlify/api-block/', import.meta.url),
);
const importFixtures = fileURLToPath(new URL('../../../../test/fixtures/import/', import.meta.url));
const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-import-pipeline-'));
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const pipelineParts = createImportPipelineParts({
  configModule,
  gitRepositoryService: new GitRepositoryService(new SpawnProcessRunner(), gitExecutable),
  yamlSourceService,
  specLoaderService: openapiModule.specLoaderService,
  transformTargetService: openapiModule.transformTargetService,
  bootstrapModule: createBootstrapModule(
    openapiModule.specPointerService,
    configModule.editionService,
    new YamlEditService(),
    new ModelNamingService(),
  ),
  undoShell: new PosixUndoShell(),
  isClientOptionNameFree: () => true,
  sdkNameRules: {
    isClientNameWritable: () => true,
    isPackageNameWritable: () => true,
    isModelNameFree: () => true,
  },
});
const pipeline = new ImportPipelineService(pipelineParts);
let directoryCount = 0;

/** A fresh directory under the scratch root, holding a copy of `fixture` when one is given. */
function createDirectory(fixture: string | null): string {
  directoryCount += 1;
  const directory = join(scratchDirectory, `case-${String(directoryCount)}`);
  if (fixture === null) {
    mkdirSync(directory, { recursive: true });
  } else {
    cpSync(fixture, directory, { recursive: true });
  }
  return directory;
}

/** The pipeline request for a directory, detecting the source. */
function requestFor(startDirectory: string): IImportPipelineRequest {
  return {
    startDirectory,
    from: null,
    apiName: null,
    targets: [],
    org: null,
    specOverrides: [],
    isDirtyAllowed: false,
  };
}

describe('ImportPipelineService', () => {
  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('finds no source in a directory holding only a spec', async () => {
    const directory = createDirectory(null);
    writeFileSync(join(directory, 'openapi.yml'), 'openapi: 3.0.3\n');

    const planned = await pipeline.plan(
      requestFor(directory),
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(planned).toBeNull();
  });

  it('lays a Mintlify import over the bootstrap guess for its spec', async () => {
    const directory = createDirectory(mintlifyFixture);
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const planned = await pipeline.plan(requestFor(directory), collector);

    expect(planned?.match.source).toBe(ImportSource.mintlify);
    const text = planned?.plan.configText ?? '';
    expect(text.startsWith(`${configSchemaModeline}\n`)).toBe(true);
    expect(text).toContain('organization:\n  name: Acme Docs\n');
    expect(text).toContain('  pets:\n');
    expect(text).toContain('        endpoint: get /pets');
    expect(text).toContain('create: post /pets');
    expect(text).toContain('  transforms:\n');
    const guessed = collector
      .list()
      .filter(({ code }) => code === 'Import/Guessed')
      .map(({ message }) => message);
    expect(guessed.some((message) => message.includes('resources'))).toBe(true);
  });

  it.each([
    [ImportSource.mintlify, 'api-reference/openapi.yaml', []],
    [ImportSource.fern, 'fern/openapi/openapi.yml', []],
    [ImportSource.speakeasy, 'petstore.yaml', ['petstore.yaml']],
  ])(
    'converts the hand-written x-codeSamples of a %s project once (user ruling N2)',
    async (source, specFile, specOverrides) => {
      const directory = createDirectory(null);
      if (source === ImportSource.speakeasy) {
        mkdirSync(join(directory, '.speakeasy'));
        cpSync(
          join(importFixtures, 'speakeasy/go-gen.yaml'),
          join(directory, '.speakeasy/gen.yaml'),
        );
        cpSync(join(importFixtures, 'speakeasy/petstore.yaml'), join(directory, 'petstore.yaml'));
      } else {
        const name = source === ImportSource.fern ? 'fern/sdk-config' : 'mintlify/api-block';
        cpSync(join(importFixtures, name), directory, { recursive: true });
      }
      const specPath = join(directory, specFile);
      writeFileSync(
        specPath,
        readFileSync(specPath, 'utf8').replace(
          '    get:\n',
          '    get:\n      x-codeSamples: [{ lang: python, source: client.first() }]\n',
        ),
      );
      const collector = new DiagnosticCollector(diagnosticCatalogue);

      const planned = await pipeline.plan(
        {
          ...requestFor(directory),
          specOverrides: specOverrides.map((path) => join(directory, path)),
        },
        collector,
      );

      const text = planned?.plan.configText ?? '';
      expect(planned?.match.source).toBe(source);
      expect(text).toContain('target: $.paths\n');
      expect(text).toMatch(/^ +get:\n +x-stainless-snippets:/mu);
      expect(text).toContain('python: client.first()');
      expect(
        collector.list().filter(({ message }) => message.includes('hand-written x-codeSamples (')),
      ).toHaveLength(1);
    },
  );

  it('plans the same bytes twice from the same files', async () => {
    const first = await pipeline.plan(
      requestFor(createDirectory(mintlifyFixture)),
      new DiagnosticCollector(diagnosticCatalogue),
    );
    const second = await pipeline.plan(
      requestFor(createDirectory(mintlifyFixture)),
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(second?.plan.configText).toBe(first?.plan.configText);
  });

  it('copies a Stainless config without merging it with a guess', async () => {
    const directory = createDirectory(null);
    writeFileSync(join(directory, 'stainless.yml'), 'organization:\n  name: acme\n');
    writeFileSync(join(directory, 'openapi.yml'), 'openapi: 3.0.3\n');

    const planned = await pipeline.plan(
      requestFor(directory),
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(planned?.match.source).toBe(ImportSource.stainless);
    expect(planned?.plan.configText).toBe(`${configSchemaModeline}\norganization:\n  name: acme\n`);
  });

  it.each(['acme.stainlex.yml', '.stainlex/workspace.json'])(
    'ignores a foreign source beside %s, and still plans it with --from',
    async (configFile) => {
      const directory = createDirectory(mintlifyFixture);
      mkdirSync(join(directory, '.stainlex'));
      writeFileSync(join(directory, 'config.yml'), '{}\n');
      writeFileSync(join(directory, configFile), '{ "stainless_config": "../config.yml" }\n');
      const collector = new DiagnosticCollector(diagnosticCatalogue);

      expect(await pipeline.plan(requestFor(directory), collector)).toBeNull();
      const named = await pipeline.plan(
        { ...requestFor(directory), from: ImportSource.mintlify },
        collector,
      );
      expect(named?.match.source).toBe(ImportSource.mintlify);
    },
  );

  it.each([
    [
      'has no Go SDK',
      '  cli: { binary_name: acme }',
      '  cli: { binary_name: acme, skip: true }',
      undefined,
    ],
    [
      'can be built',
      '  go: { package_name: acme, production_repo: acme/acme-go }\n  cli: {}',
      '  cli: {}',
      { output_path: '../sdks/cli' },
    ],
  ])(
    'sets up a CLI of another tool that %s (R92)',
    async (_, targetLines, expectedLine, expectedTarget) => {
      const directory = createDirectory(null);
      const cliImporter: IConfigImporter = {
        source: ImportSource.fern,
        isConfigComplete: true,
        detect: (request) => ({
          source: ImportSource.fern,
          rootDirectory: request.startDirectory,
          markerPaths: [join(request.startDirectory, 'fern/fern.config.json')],
          specPaths: [],
          apiNames: [],
        }),
        plan: (match) =>
          Promise.resolve({
            configPath: join(match.rootDirectory, 'stainlex.yml'),
            configText: `environments: { production: https://api.acme.example }\ntargets:\n${targetLines}\n`,
            workspaceFile: '{ "targets": {} }\n',
            workspaceFilePath: join(match.rootDirectory, '.stainlex/workspace.json'),
            fileChanges: [],
            checklist: [],
          }),
      };
      const collector = new DiagnosticCollector(diagnosticCatalogue);
      const planned = await new ImportPipelineService({
        ...pipelineParts,
        configImporters: [cliImporter],
        importDetectionService: new ImportDetectionService([cliImporter]),
      }).plan(requestFor(directory), collector);

      expect(planned?.plan.configText).toContain(`${expectedLine}\n`);
      expect(JSON.parse(planned?.plan.workspaceFile ?? '')).toEqual({
        targets: expectedTarget === undefined ? {} : { cli: expectedTarget },
      });
      expect(collector.list().map(({ code }) => code)).not.toContain('Import/MissingValue');
    },
  );

  it('refuses a plan whose config discovery would not find', async () => {
    const directory = createDirectory(null);
    const strayImporter: IConfigImporter = {
      source: ImportSource.fern,
      isConfigComplete: true,
      detect: (request) => ({
        source: ImportSource.fern,
        rootDirectory: request.startDirectory,
        markerPaths: [join(request.startDirectory, 'fern/fern.config.json')],
        specPaths: [],
        apiNames: [],
      }),
      plan: (match) =>
        Promise.resolve({
          configPath: join(match.rootDirectory, 'nested/stainlex.yml'),
          configText: null,
          workspaceFile: null,
          workspaceFilePath: null,
          fileChanges: [],
          checklist: [],
        }),
    };
    const strayPipeline = new ImportPipelineService({
      ...pipelineParts,
      configImporters: [strayImporter],
      importDetectionService: new ImportDetectionService([strayImporter]),
    });

    await expect(
      strayPipeline.plan(requestFor(directory), new DiagnosticCollector(diagnosticCatalogue)),
    ).rejects.toThrow(ImportConfigUndiscoverableException);
  });
});
