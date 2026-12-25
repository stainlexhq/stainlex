import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { createStubServer, importGeneratedClient } from './stub-server.spec-support.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-browser-guard-'));
const stubServer = createStubServer();

/** One GET the generated client can send. */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Pings, version: 1.0.0 }',
  'paths:',
  '  /pings:',
  '    get:',
  "      responses: { '200': { description: ok, content: { application/json: { schema: { type: object } } } } }",
  '',
].join('\n');

/** The constructor options these tests pass. */
interface IGeneratedClientOptions {
  baseURL?: string;
  dangerouslyAllowBrowser?: boolean;
}

/** A generated client, read through the one method these tests call. */
interface IGeneratedClient {
  pings: { list(): Promise<object> };
}

/** A generated client class. */
type GeneratedClientClass = new (options?: IGeneratedClientOptions) => IGeneratedClient;

/** The part of a generated `src/client.ts` these tests import. */
interface IGeneratedClientModule {
  Acme: GeneratedClientClass;
}

/** What one build of a config wrote: its client file and every file, to compile and import. */
interface IBuiltSdk {
  clientFile: string;
  files: readonly IOutputFile[];
}

/**
 * Builds and writes a one-method SDK through the real pipeline.
 *
 * @param browserLines - the `browser` lines under `targets.typescript.options`, each indented eight
 *   spaces; none leaves the key unset.
 * @param clientSettings - the `client_settings` lines, each indented two spaces.
 * @returns the written client file and every file.
 */
async function buildSdk(
  browserLines: readonly string[],
  clientSettings: readonly string[] = [],
): Promise<IBuiltSdk> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(
    configPath,
    [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      ...(clientSettings.length === 0 ? [] : ['client_settings:', ...clientSettings]),
      'targets:',
      '  typescript:',
      '    package_name: acme',
      ...(browserLines.length === 0 ? [] : ['    options:', '      browser:', ...browserLines]),
      'resources:',
      '  pings:',
      '    methods:',
      '      list: get /pings',
      '',
    ].join('\n'),
  );
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [specPath],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the browser guard fixture did not load');
  }
  const model = sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
      reservedTypeNames: ['Array', 'Record'],
    },
    collector,
  );
  const files = await typeScriptWriter.write(model, context);
  const clientFile = files.find(({ path }) => path === 'src/client.ts')?.content;
  if (clientFile === undefined) {
    throw new Error('src/client.ts was not written');
  }
  return { clientFile, files };
}

/** Asserts that a written SDK compiles as both kinds of consumer (R35). */
function expectCompiles(files: readonly IOutputFile[]): void {
  const outcome = compileStrictly(files, temporaryDirectory);

  expect(outcome.output).toBe('');
  expect(outcome.status).toBe(0);
}

/** Imports a written SDK's client class. */
async function importAcme(files: readonly IOutputFile[]): Promise<GeneratedClientClass> {
  return (await importGeneratedClient<IGeneratedClientModule>(files, temporaryDirectory)).Acme;
}

/** Makes this Node runtime browser-like until the test ends: a `window` with a `document`. */
function stubBrowser(): void {
  vi.stubGlobal('window', { document: {} });
  if (!Reflect.has(globalThis, 'navigator')) {
    vi.stubGlobal('navigator', { userAgent: 'test' });
  }
}

/** Counts the occurrences of a text in a file. */
function countOf(content: string, text: string): number {
  return content.split(text).length - 1;
}

beforeAll(async () => {
  await stubServer.start();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await stubServer.stop();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

describe('the browser guard in TypeScript (F21 acceptance 6, M2c task 117)', () => {
  it('allow writes no check, no option and no import, and compiles', async () => {
    const { clientFile, files } = await buildSdk(['        state: allow']);

    expect(clientFile).not.toContain('isRunningInBrowser');
    expect(clientFile).not.toContain('assertBrowserAllowed');
    expect(clientFile).not.toContain('dangerouslyAllowBrowser');
    expectCompiles(files);
  });

  it('the browserGuard slot is filled exactly once: one method and one call under disallow and dangerous_allow', async () => {
    for (const state of ['disallow', 'dangerous_allow']) {
      const { clientFile } = await buildSdk([`        state: ${state}`]);

      expect(countOf(clientFile, '#assertBrowserAllowed('), state).toBe(2);
    }
  });

  it('unset is disallow: a Node client never throws, and a browser-like one throws AcmeError with the default text, which names no option', async () => {
    const { clientFile, files } = await buildSdk([]);
    expectCompiles(files);
    const Acme = await importAcme(files);

    expect(() => new Acme()).not.toThrow();
    stubBrowser();
    expect(() => new Acme()).toThrow(
      /^The Acme client refuses to run in a browser-like environment/,
    );
    expect(() => new Acme({ dangerouslyAllowBrowser: true })).toThrow(/browser-like/);
    expect(clientFile).not.toContain('dangerouslyAllowBrowser');
  });

  it('f21-acceptance-6: a browser-like disallow client throws the configured message', async () => {
    const { files } = await buildSdk([
      '        state: disallow',
      '        message: Call Acme from your server, never from a page.',
    ]);
    const Acme = await importAcme(files);
    stubBrowser();

    expect(() => new Acme()).toThrow('Call Acme from your server, never from a page.');
  });

  it('a dangerous_allow client with dangerouslyAllowBrowser true sends its request, with the browser headers', async () => {
    const { clientFile, files } = await buildSdk([
      '        state: dangerous_allow',
      "        headers: { X-Acme-Browser: '1' }",
    ]);
    expectCompiles(files);
    const Acme = await importAcme(files);
    stubBrowser();
    stubServer.reset(() => ({ body: {} }));

    expect(() => new Acme({ baseURL: stubServer.baseUrl })).toThrow(
      /dangerouslyAllowBrowser: true/,
    );
    await new Acme({ baseURL: stubServer.baseUrl, dangerouslyAllowBrowser: true }).pings.list();
    expect(stubServer.received).toHaveLength(1);
    expect(stubServer.receivedHeaders[0]?.['x-acme-browser']).toBe('1');
    expect(clientFile).toContain(
      '@param {boolean} [opts.dangerouslyAllowBrowser=false] - Lets the client be constructed in a browser-like environment.',
    );
  });

  it('browser headers are sent only from a browser-like runtime, after the platform headers, and a default header of the same name wins (UNCONFIRMED)', async () => {
    const { clientFile, files } = await buildSdk(
      ['        state: allow', "        headers: { X-Acme-Browser: '1', X-Acme-Origin: page }"],
      ['  default_headers: { X-Acme-Origin: server }'],
    );
    expectCompiles(files);
    const Acme = await importAcme(files);
    stubServer.reset(() => ({ body: {} }));

    await new Acme({ baseURL: stubServer.baseUrl }).pings.list();
    stubBrowser();
    await new Acme({ baseURL: stubServer.baseUrl }).pings.list();

    expect(stubServer.receivedHeaders[0]?.['x-acme-browser']).toBeUndefined();
    expect(stubServer.receivedHeaders[1]?.['x-acme-browser']).toBe('1');
    expect(stubServer.receivedHeaders[1]?.['x-acme-origin']).toBe('server');
    expect(clientFile.indexOf('...getPlatformHeaders(),')).toBeLessThan(
      clientFile.indexOf('...(isRunningInBrowser()'),
    );
  });

  it('browser headers are still sent when omit_stainless_headers drops the platform headers', async () => {
    const { clientFile, files } = await buildSdk(
      ['        state: allow', "        headers: { X-Acme-Browser: '1' }"],
      ['  omit_stainless_headers: true'],
    );
    expectCompiles(files);

    expect(clientFile).not.toContain('getPlatformHeaders');
    expect(clientFile).toContain("...(isRunningInBrowser() ? { 'X-Acme-Browser': '1' } : {}),");
  });
});
