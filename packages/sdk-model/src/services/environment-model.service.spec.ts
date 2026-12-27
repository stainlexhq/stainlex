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
import type { IEnvironmentModel } from '../interfaces/i-environment-model.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import { ClientOptionModelService } from './client-option-model.service.js';
import { ConfigKeyOrderService } from './config-key-order.service.js';
import { EnvironmentModelService } from './environment-model.service.js';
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
const environmentModelService = new EnvironmentModelService(keyPathService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-environment-model-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** The environments a config builds, and what the build reported. */
interface IBuiltEnvironments {
  environments: IEnvironmentModel[];
  findings: readonly IDiagnostic[];
}

/**
 * Loads the acme M0 spec, which the build context carries; the environments never read it.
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

/**
 * Builds the environments of a config with the given lines, after its options.
 *
 * @param lines - the config's `environments` and `client_settings` lines.
 * @returns the environments and the findings.
 */
async function buildEnvironments(lines: readonly string[]): Promise<IBuiltEnvironments> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const configPath = join(directory, 'stainlex.yml');
  writeFileSync(configPath, ['organization: { name: acme }', ...lines, ''].join('\n'));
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
  const options = clientOptionModelService.buildOptions(context);
  return {
    environments: environmentModelService.buildEnvironments(context, options),
    findings: collector.list(),
  };
}

const regionOption = [
  'client_settings:',
  '  opts:',
  '    region: { type: string, server_variable: region, default: eu }',
];

describe('EnvironmentModelService (F10 target contracts 3 and 5)', () => {
  it('keeps every environment in source order, URL templates as written', async () => {
    const { environments, findings } = await buildEnvironments([
      'environments:',
      '  production: https://{region}.api.acme.test',
      '  sandbox: https://sandbox.acme.test',
      ...regionOption,
    ]);

    expect(environments).toEqual([
      { name: 'production', baseUrl: 'https://{region}.api.acme.test' },
      { name: 'sandbox', baseUrl: 'https://sandbox.acme.test' },
    ]);
    expect(findings).toEqual([]);
  });

  it('{region} with no option is Environment/InvalidURL', async () => {
    const { findings } = await buildEnvironments([
      'environments:',
      '  production: https://{region}.api.acme.test',
    ]);

    expect(findings).toEqual([
      expect.objectContaining({
        code: 'Environment/InvalidURL',
        severity: DiagnosticSeverity.error,
        message:
          'environments.production: https://{region}.api.acme.test has {region}, which no client option fills.',
      }),
    ]);
    expect(findings[0]?.location.config?.line).toBe(3);
  });

  it('a URL that does not parse once each {var} is x is Environment/InvalidURL', async () => {
    const { findings } = await buildEnvironments([
      'environments:',
      '  production: "https://{region}.api.acme.test:port"',
      ...regionOption,
    ]);

    expect(findings.map(({ code, severity }) => [code, severity])).toEqual([
      ['Environment/InvalidURL', DiagnosticSeverity.error],
    ]);
  });

  it('//api.acme.test is Environment/ProtocolRelativeURL', async () => {
    const { environments, findings } = await buildEnvironments([
      'environments:',
      '  production: //api.acme.test',
    ]);

    expect(findings.map(({ code, severity }) => [code, severity])).toEqual([
      ['Environment/ProtocolRelativeURL', DiagnosticSeverity.note],
    ]);
    expect(environments).toEqual([{ name: 'production', baseUrl: '//api.acme.test' }]);
  });

  it('no environments builds none, with no finding', async () => {
    expect(await buildEnvironments([])).toEqual({ environments: [], findings: [] });
  });
});
