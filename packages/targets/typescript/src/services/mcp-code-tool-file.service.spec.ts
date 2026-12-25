import {
  CredentialRole,
  type IClientModel,
  type IClientOptionModel,
  type ISdkModel,
  type ISecuritySchemeModel,
  ModelNamingService,
  OptionTransportLocation,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildMcpFileRequest } from '../test-support/mcp-server.spec-support.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { McpCodeToolFileService } from './mcp-code-tool-file.service.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

const service = new McpCodeToolFileService(new TypeScriptNamingService(new ModelNamingService()));

let model: ISdkModel;
let apiKey: IClientOptionModel;
let bearerScheme: ISecuritySchemeModel;

beforeAll(async () => {
  model = await buildAcmeFixtureModel();
  const [option] = model.client.options;
  const [scheme] = model.client.securitySchemes;
  if (option === undefined || scheme === undefined) {
    throw new Error('the fixture has no credential');
  }
  apiKey = option;
  bearerScheme = scheme;
});

/** Builds the file for the fixture's client with the given parts changed, and reads one constant of it. */
async function readConstant(name: string, client: Partial<IClientModel> = {}): Promise<unknown> {
  const [file] = await service.buildFiles(
    buildMcpFileRequest({ ...model, client: { ...model.client, ...client } }),
  );
  const [, json = ''] =
    new RegExp(`const ${name}(?:: [^=]*)? = ([^;]*);`, 'u').exec(file?.content ?? '') ?? [];
  return JSON.parse(json);
}

/** An option that belongs to no security scheme. */
const toPlainOption = (
  name: string,
  parts: Partial<IClientOptionModel> = {},
): IClientOptionModel => ({
  ...apiKey,
  name,
  environmentVariable: `ACME_${name.toUpperCase()}`,
  securitySchemeName: null,
  credentialRole: null,
  ...parts,
});

const inHeader = (name: string): Partial<IClientOptionModel> => ({
  transport: { location: OptionTransportLocation.header, name },
});

describe('McpCodeToolFileService', () => {
  it('gives the sandbox no value of an option that is or may be a credential', async () => {
    const options = [
      apiKey,
      toPlainOption('user', { securitySchemeName: 'B', credentialRole: CredentialRole.username }),
      // Nothing says what it is for.
      toPlainOption('webhook'),
      // Its name does.
      toPlainOption('admin_token', inHeader('X-Admin')),
      toPlainOption('region', inHeader('X-Region')),
      toPlainOption('tenant', { serverVariable: 'tenant' }),
    ];

    expect(await readConstant('credentialOptions', { options })).toEqual([
      { name: 'apiKey', isSecret: true },
      // Hiding a user name in an answer would spoil its data.
      { name: 'user', isSecret: false },
      { name: 'webhook', isSecret: true },
      { name: 'adminToken', isSecret: true },
    ]);
    expect(await readConstant('openVariables', { options })).toEqual([
      'ACME_REGION',
      'ACME_TENANT',
    ]);
  });

  it('keeps back a variable that a credential shares with another option', async () => {
    const options = [
      apiKey,
      toPlainOption('region', {
        ...inHeader('X-Region'),
        environmentVariable: apiKey.environmentVariable,
      }),
    ];

    expect(await readConstant('openVariables', { options })).toEqual([]);
  });

  it('lists where credentials are sent, for the gate to take from the server alone', async () => {
    const toKeyScheme = (
      name: string,
      apiKeyLocation: ParameterLocation,
    ): ISecuritySchemeModel => ({
      ...bearerScheme,
      kind: SecuritySchemeKind.apiKey,
      apiKeyName: name,
      apiKeyLocation,
    });
    const client = {
      securitySchemes: [
        toKeyScheme('X-Api-Key', ParameterLocation.header),
        toKeyScheme('key', ParameterLocation.query),
        toKeyScheme('session', ParameterLocation.cookie),
      ],
      options: [
        apiKey,
        toPlainOption('admin_token', inHeader('X-Admin')),
        toPlainOption('region', inHeader('X-Region')),
      ],
    };

    expect(await readConstant('credentialHeaders', client)).toEqual(['X-Api-Key', 'X-Admin']);
    expect(await readConstant('credentialQueryNames', client)).toEqual(['key']);
  });

  it('states the package, the limits and the oldest Deno', async () => {
    expect(await readConstant('sdkPackageName')).toBe('acme');
    expect(await readConstant('logVariable')).toBe('ACME_LOG');
    expect(await readConstant('minimumDenoVersion')).toBe('2.9');
    expect(await readConstant('sandboxLimits')).toEqual({
      runMilliseconds: 300_000,
      resultCharacters: 100_000,
      heapMegabytes: 512,
    });
  });
});
