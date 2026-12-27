import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule, KeyPathService } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import {
  createOpenapiModule,
  type ISpecDocument,
  NodeRemoteDocumentFetcher,
} from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { ArrayFormat } from '../enums/array-format.enum.js';
import { NestedFormat } from '../enums/nested-format.enum.js';
import { OptionTransportLocation } from '../enums/option-transport-location.enum.js';
import type { IClientOptionModel } from '../interfaces/i-client-option-model.js';
import type { IHeaderEntryModel } from '../interfaces/i-header-entry-model.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import { ClientOptionModelService } from './client-option-model.service.js';
import { ConfigKeyOrderService } from './config-key-order.service.js';
import { defaultCasing } from './type-reference.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const configModule = createConfigModule(yamlSourceService);
const keyPathService = new KeyPathService();
const configKeyOrderService = new ConfigKeyOrderService(keyPathService);
const clientOptionModelService = new ClientOptionModelService(keyPathService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-client-option-model-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Loads the acme M0 spec, which the build context carries; the options never read it.
 *
 * @returns the loaded spec.
 */
async function loadSpec(): Promise<ISpecDocument> {
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureDirectory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    new DiagnosticCollector(diagnosticCatalogue),
  );
  if (spec === null) {
    throw new Error('openapi.yml did not load');
  }
  return spec;
}

/** The options and default headers a config builds, and what the build reported. */
interface IBuiltClientOptions {
  options: IClientOptionModel[];
  defaultHeaders: IHeaderEntryModel[];
  findings: readonly IDiagnostic[];
}

/**
 * Builds the options and default headers of a config with the given `client_settings` lines.
 *
 * @param lines - the config's `client_settings` entries, each indented two spaces.
 * @returns the options, the default headers and the findings.
 */
async function buildClientOptions(lines: readonly string[]): Promise<IBuiltClientOptions> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const configPath = join(directory, 'stainlex.yml');
  writeFileSync(
    configPath,
    ['organization: { name: acme }', 'client_settings:', ...lines, ''].join('\n'),
  );
  const loadFindings = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, loadFindings);
  const config = configModule.configValidationService.validate(configDocument, loadFindings);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  if (config === null) {
    throw new Error('stainlex.yml did not validate');
  }
  const context: ISdkModelBuildContext = {
    spec: await loadSpec(),
    collector,
    reportedSchemaFindings: new Set(),
    querySettings: {
      arrayFormat: ArrayFormat.comma,
      nestedFormat: NestedFormat.brackets,
      targetDefaults: [],
    },
    clientAuthHeaderNamesByEndpoint: new Map(),
    configDocument,
    config,
    keyOrder: configKeyOrderService.index(configDocument.positions),
    modelNamesByReference: new Map(),
    modelNamesByLink: new Map(),
    modelNamesByDuplicatePointer: new Map(),
    propertyOnlyNullableReferences: new Set<string>(),
    isVariantTitleFirst: false,
    namingOverrideCarriers: new Map(),
    sharedTypes: null,
    ownModelPointer: null,
    direction: null,
    isMultipartBody: false,
    casing: defaultCasing,
    reservedTypeNames: [],
    generatedTargets: ['typescript'],
    declaredModelNames: new Set<string>(),
    claimedTypeNames: new Set<string>(),
    claimedTypeNamesByFamily: new Map(),
    leftOutEndpointKeys: new Set<string>(),
    endpointsByKey: new Map(),
    specMethodDeclarations: [],
  };
  return {
    options: clientOptionModelService.buildOptions(context),
    defaultHeaders: clientOptionModelService.buildDefaultHeaders(
      ['client_settings', 'default_headers'],
      context.config.client_settings?.default_headers,
      context,
    ),
    findings: collector.list(),
  };
}

describe('ClientOptionModelService transports and default headers (F10 contracts 6 and 7)', () => {
  it.each([
    ['send_in_header', 'Acme-Version', OptionTransportLocation.header],
    ['send_as_query_param', 'trace', OptionTransportLocation.query],
    ['send_as_body_param', 'tenant', OptionTransportLocation.body],
    ['send_as_path_param', 'account_id', OptionTransportLocation.path],
  ])('%s %s is a %s transport', async (key, name, location) => {
    const { options, findings } = await buildClientOptions([
      '  opts:',
      `    value: { type: string, ${key}: ${name} }`,
    ]);

    expect(options.map(({ transport }) => transport)).toEqual([{ location, name }]);
    expect(findings).toEqual([]);
  });

  it('required_in_tests sets isRequiredInTests, and an option without it is false (M2c task 122)', async () => {
    const { options, findings } = await buildClientOptions([
      '  opts:',
      '    marked: { type: string, nullable: true, required_in_tests: true }',
      '    unmarked: { type: string, nullable: true }',
      '    declined_mark: { type: string, required_in_tests: false }',
    ]);

    expect(options.map(({ name, isRequiredInTests }) => [name, isRequiredInTests])).toEqual([
      ['marked', true],
      ['unmarked', false],
      ['declined_mark', false],
    ]);
    expect(findings).toEqual([]);
  });

  it('an option with no send_* key has no transport', async () => {
    const { options } = await buildClientOptions(['  opts:', '    value: { type: string }']);

    expect(options.map(({ transport }) => transport)).toEqual([null]);
  });

  it('two send_* keys raise NotYetHonoured on the second, and the first is the transport', async () => {
    const { options, findings } = await buildClientOptions([
      '  opts:',
      '    value:',
      '      type: string',
      '      send_as_query_param: v',
      '      send_in_header: X-Value',
    ]);

    expect(options.map(({ transport }) => transport)).toEqual([
      { location: OptionTransportLocation.query, name: 'v' },
    ]);
    expect(findings).toEqual([
      expect.objectContaining({
        code: 'Config/NotYetHonoured',
        severity: DiagnosticSeverity.error,
        message:
          'client_settings.opts.value.send_in_header is not honoured yet, because client_settings.opts.value already sends the option with send_as_query_param.',
      }),
    ]);
    expect(findings[0]?.location.config?.line).toBe(7);
  });

  it.each([
    ['send_in_header', 'X-Value', 'x-value'],
    ['send_as_query_param', 'v', 'v'],
    ['send_as_body_param', 'v', 'v'],
    ['send_as_path_param', 'v', 'v'],
  ])(
    'a second option with %s %s raises NotYetHonoured at its key, and sends nothing',
    async (key, firstName, secondName) => {
      const { options, findings } = await buildClientOptions([
        '  opts:',
        `    first: { type: string, ${key}: ${firstName} }`,
        `    second: { type: string, ${key}: ${secondName} }`,
      ]);

      expect(options.map(({ transport }) => transport?.name ?? null)).toEqual([firstName, null]);
      expect(findings).toEqual([
        expect.objectContaining({
          code: 'Config/NotYetHonoured',
          severity: DiagnosticSeverity.error,
          message: `client_settings.opts.second.${key} is not honoured yet, because client_settings.opts.first already sends ${secondName} there.`,
        }),
      ]);
    },
  );

  it('default_headers keep the config order', async () => {
    const { defaultHeaders, findings } = await buildClientOptions([
      '  default_headers:',
      '    X-B: two',
      '    X-A: one',
    ]);

    expect(defaultHeaders).toEqual([
      { name: 'X-B', value: 'two' },
      { name: 'X-A', value: 'one' },
    ]);
    expect(findings).toEqual([]);
  });

  it('a default header that is not a string is NotYetHonoured, and is not sent', async () => {
    const { defaultHeaders, findings } = await buildClientOptions([
      '  default_headers:',
      '    X-Count: 3',
      '    X-A: one',
    ]);

    expect(defaultHeaders).toEqual([{ name: 'X-A', value: 'one' }]);
    expect(findings).toEqual([
      expect.objectContaining({
        code: 'Config/NotYetHonoured',
        severity: DiagnosticSeverity.error,
        message:
          'client_settings.default_headers.X-Count: 3 is not honoured yet, because a default header value must be a string.',
      }),
    ]);
  });
});
