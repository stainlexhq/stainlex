import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createDiagnosticsModule,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import type { IMonitorApiModel, IMonitorBuildSource } from '@stainlex/monitor';
import { NodeFileSystem } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import { PostmanConverterMissingException } from '../exceptions/postman-converter-missing.exception.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanGenerateSteps } from '../interfaces/i-postman-generate-steps.js';
import type { IPostmanModuleParts } from '../interfaces/i-postman-module-parts.js';
import { PostmanCollectionService } from './postman-collection.service.js';

/** The parts the use case reads. */
type TGenerateParts = Pick<
  IPostmanModuleParts,
  'loadApiModel' | 'converter' | 'fileSystem' | 'diagnosticsModule'
>;

const acme = await loadAcmeFixture();
const apiModel: IMonitorApiModel = { model: acme.model, spec: acme.spec };
const converted: IPostmanCollection = { info: { name: 'Acme', schema: 'converter' }, item: [] };
const assembled: IPostmanCollection = { info: { name: 'Acme', schema: 'stainlex' }, item: [] };
/** A step finding; a catalogued code, since the collector refuses any other. */
const stepFinding: IDiagnostic = {
  code: 'Postman/ConversionFailed',
  severity: DiagnosticSeverity.error,
  message: 'a step finding',
  location: { spec: null, config: null, surface: null },
  target: null,
  fix: null,
};
const temporaryRoots: string[] = [];

/** A fresh directory standing in for the start directory. */
function aStartDirectory(): string {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-postman-generate-'));
  temporaryRoots.push(root);
  return root;
}

/** The build source of a start directory. */
function aBuildSource(startDirectory: string): IMonitorBuildSource {
  return {
    startDirectory,
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
  };
}

/** Fake steps: each returns a fixed value, the identity step two files. */
function fakeSteps(): IPostmanGenerateSteps {
  return {
    methodIndex: {
      listKeptMethods: () => [],
      listBoundKeys: () => new Set<string>(),
      listWebSocketDiagnostics: () => [],
    },
    requestMatch: {
      listSpecKeys: () => new Set<string>(),
      pairRequests: () => ({
        pairings: [],
        unmatchedRequests: [],
        unconvertedMethods: [],
        requestsNotInSdk: 2,
        diagnostics: [stepFinding],
      }),
    },
    assembler: {
      assemble: () => ({
        collection: assembled,
        requestCount: 7,
        folderCount: 3,
      }),
    },
    auth: { applyAuth: () => [] },
    environment: { buildEnvironments: () => [{ name: 'production', values: [] }] },
    identity: {
      applyStableIds: () => undefined,
      toCollectionFiles: () => [
        { path: 'acme.postman_collection.json', content: '{"collection":true}\n' },
        { path: 'acme.production.postman_environment.json', content: '{"environment":true}\n' },
      ],
    },
  };
}

/** Parts over the acme model, a converter answering `converted` and the real file system. */
function fakeParts(overrides: Partial<TGenerateParts> = {}): TGenerateParts {
  return {
    loadApiModel: {
      load: () => Promise.resolve({ apiModel, diagnostics: [], enabledTargets: ['typescript'] }),
    },
    converter: { convert: () => Promise.resolve(converted) },
    fileSystem: new NodeFileSystem(),
    diagnosticsModule: createDiagnosticsModule(),
    ...overrides,
  };
}

describe('PostmanCollectionService (F49, task 1408)', () => {
  afterAll(() => {
    for (const root of temporaryRoots) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('runs every step and writes the files under --out, counting the endpoints not in the SDK from the pairing', async () => {
    const startDirectory = aStartDirectory();
    const steps = fakeSteps();
    const convert = vi.fn(() => Promise.resolve(converted));
    const assemble = vi.spyOn(steps.assembler, 'assemble');
    const buildEnvironments = vi.spyOn(steps.environment, 'buildEnvironments');
    const listKeptMethods = vi.spyOn(steps.methodIndex, 'listKeptMethods');

    const outcome = await new PostmanCollectionService(
      fakeParts({ converter: { convert } }),
      steps,
    ).generate({
      buildSource: aBuildSource(startDirectory),
      outputDirectory: 'postman/',
      isDryRun: false,
    });

    expect(convert).toHaveBeenCalledWith(acme.spec.bundledDocument);
    expect(listKeptMethods).toHaveBeenCalledWith(acme.model, ['typescript']);
    expect(assemble.mock.calls[0]?.[0]).toBe(converted);
    expect(buildEnvironments).toHaveBeenCalledWith(assembled, acme.model);
    expect(outcome).toEqual({
      files: [
        'postman/acme.postman_collection.json',
        'postman/acme.production.postman_environment.json',
      ],
      requestCount: 7,
      folderCount: 3,
      endpointsNotInSdk: 2,
      diagnostics: [stepFinding],
      isFailing: false,
    });
    expect(
      readFileSync(join(startDirectory, 'postman', 'acme.postman_collection.json'), 'utf8'),
    ).toBe('{"collection":true}\n');
  });

  it('overwrites its own files and leaves every other file under --out alone', async () => {
    const startDirectory = aStartDirectory();
    const outputPath = join(startDirectory, 'postman');
    mkdirSync(outputPath);
    writeFileSync(join(outputPath, 'acme.postman_collection.json'), 'old');
    writeFileSync(join(outputPath, 'notes.md'), 'kept');

    await new PostmanCollectionService(fakeParts(), fakeSteps()).generate({
      buildSource: aBuildSource(startDirectory),
      outputDirectory: 'postman',
      isDryRun: false,
    });

    expect(readFileSync(join(outputPath, 'acme.postman_collection.json'), 'utf8')).toBe(
      '{"collection":true}\n',
    );
    expect(readFileSync(join(outputPath, 'notes.md'), 'utf8')).toBe('kept');
  });

  it('lists the files and writes nothing with --dry-run', async () => {
    const startDirectory = aStartDirectory();

    const outcome = await new PostmanCollectionService(fakeParts(), fakeSteps()).generate({
      buildSource: aBuildSource(startDirectory),
      outputDirectory: 'postman',
      isDryRun: true,
    });

    expect(outcome.files).toEqual([
      'postman/acme.postman_collection.json',
      'postman/acme.production.postman_environment.json',
    ]);
    expect(readdirSync(startDirectory)).toEqual([]);
  });

  it('fails with the build diagnostics and converts nothing when the model does not build', async () => {
    const startDirectory = aStartDirectory();
    const convert = vi.fn(() => Promise.resolve(converted));
    const buildDiagnostics: IDiagnostic[] = [{ ...stepFinding, message: 'the spec did not load' }];

    const outcome = await new PostmanCollectionService(
      fakeParts({
        converter: { convert },
        loadApiModel: {
          load: () =>
            Promise.resolve({ apiModel: null, diagnostics: buildDiagnostics, enabledTargets: [] }),
        },
      }),
      fakeSteps(),
    ).generate({
      buildSource: aBuildSource(startDirectory),
      outputDirectory: 'postman',
      isDryRun: false,
    });

    expect(outcome).toEqual({
      files: [],
      requestCount: 0,
      folderCount: 0,
      endpointsNotInSdk: 0,
      diagnostics: buildDiagnostics,
      isFailing: true,
    });
    expect(convert).not.toHaveBeenCalled();
    expect(readdirSync(startDirectory)).toEqual([]);
  });

  it('passes Postman/ConverterMissing on and writes nothing', async () => {
    const startDirectory = aStartDirectory();
    const missing = new PostmanConverterMissingException('/cache', 'no marker.');

    const generating = new PostmanCollectionService(
      fakeParts({ converter: { convert: () => Promise.reject(missing) } }),
      fakeSteps(),
    ).generate({
      buildSource: aBuildSource(startDirectory),
      outputDirectory: 'postman',
      isDryRun: false,
    });

    await expect(generating).rejects.toBe(missing);
    expect(readdirSync(startDirectory)).toEqual([]);
  });
});
