import {
  type IClientModel,
  type IClientOptionModel,
  type ISdkModel,
  ModelNamingService,
} from '@stainlex/sdk-model';
import { DiagnosticSeverity } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildMcpFileRequest, defaultMcpServer } from '../test-support/mcp-server.spec-support.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { McpCallerSettingsService } from './mcp-caller-settings.service.js';
import { McpNamingService } from './mcp-naming.service.js';
import { McpServerFileService } from './mcp-server-file.service.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

const typeScriptNamingService = new TypeScriptNamingService(new ModelNamingService());
const mcpNamingService = new McpNamingService();
const service = new McpServerFileService(
  typeScriptNamingService,
  mcpNamingService,
  new McpCallerSettingsService(typeScriptNamingService, mcpNamingService),
);

let model: ISdkModel;
let apiKey: IClientOptionModel;

beforeAll(async () => {
  model = await buildAcmeFixtureModel();
  const [option] = model.client.options;
  if (option === undefined) {
    throw new Error('the fixture has no client option');
  }
  apiKey = option;
});

/** Builds the file for the fixture's client with the given parts changed, and reads one constant of it. */
async function readConstant(name: string, client: Partial<IClientModel> = {}): Promise<unknown> {
  const [file] = await service.buildFiles(
    buildMcpFileRequest({ ...model, client: { ...model.client, ...client } }),
  );
  const [, json = ''] =
    new RegExp(`const ${name}: [^=]* = ([^;]*);`, 'u').exec(file?.content ?? '') ?? [];
  return JSON.parse(json);
}

describe('McpServerFileService', () => {
  it('exports the client class of the SDK under one name', async () => {
    const [file] = await service.buildFiles(buildMcpFileRequest(model));

    expect(file?.path).toBe('packages/mcp-server/src/server-settings.ts');
    expect(file?.content).toContain('export { Acme as ApiClient } from "acme";');
  });

  it('omits the code tool when enable_code_tool is false', async () => {
    const request = buildMcpFileRequest(model);
    const buildTools = async (
      isCodeToolEnabled: boolean,
      isDocsToolEnabled: boolean,
    ): Promise<string | undefined> => {
      const mcpServer = { ...defaultMcpServer, isCodeToolEnabled, isDocsToolEnabled };
      const [file] = await service.buildFiles({ ...request, mcpServer });
      return /const generatedTools.* = (.*);/u.exec(file?.content ?? '')?.[1];
    };

    expect(await buildTools(true, true)).toBe('["code","docs"]');
    expect(await buildTools(false, true)).toBe('["docs"]');
    expect(await buildTools(true, false)).toBe('["code"]');
  });

  it('fails the build when both tools are off (F31 acceptance 3)', () => {
    const listCodes = (isCodeToolEnabled: boolean, isDocsToolEnabled: boolean): string[] => {
      const mcpServer = { ...defaultMcpServer, isCodeToolEnabled, isDocsToolEnabled };
      const typescriptTarget = { target: 'typescript', packageName: 'acme', mcpServer };
      return service
        .listWarnings({ ...model, typescriptTarget })
        .map(({ code, severity }) => `${severity} ${code}`);
    };

    expect(listCodes(false, false)).toEqual([`${DiagnosticSeverity.error} MCP/NoToolsEnabled`]);
    expect(listCodes(true, false)).toEqual([]);
    expect(listCodes(false, true)).toEqual([]);
    expect(service.listWarnings(model)).toEqual([]);
  });

  it('drops X-Stainless-MCP when stainless headers are omitted', async () => {
    expect(await readConstant('clientHeaders')).toEqual({ 'X-Stainless-MCP': 'true' });
    expect(await readConstant('clientHeaders', { isStainlessHeadersOmitted: true })).toEqual({});
  });

  it('lists the variables the client reads, and those it needs', async () => {
    const options = [
      apiKey,
      { ...apiKey, name: 'region', environmentVariable: 'ACME_REGION', defaultValue: 'eu' },
      { ...apiKey, name: 'org', environmentVariable: 'ACME_ORG', isRequired: false },
      { ...apiKey, name: 'org_id', environmentVariable: 'ACME_ORG' },
    ];

    expect(await readConstant('clientVariables', { options })).toEqual([
      'ACME_API_KEY',
      'ACME_REGION',
      'ACME_ORG',
      'ACME_BASE_URL',
    ]);
    expect(await readConstant('requiredVariables', { options })).toEqual([
      'ACME_API_KEY',
      'ACME_ORG',
    ]);
    expect(await readConstant('requiredVariables', { environments: [] })).toEqual([
      'ACME_API_KEY',
      'ACME_BASE_URL',
    ]);
  });

  it("names the API's credentials as the log may show them", async () => {
    const securitySchemes = model.client.securitySchemes.map((scheme) => ({
      ...scheme,
      apiKeyName: 'X-Acme-Pin',
    }));
    const options = [apiKey, { ...apiKey, name: 'region', credentialRole: null }];

    expect(await readConstant('credentialNames', { options, securitySchemes })).toEqual([
      'apiKey',
      'ACME_API_KEY',
      'X-Acme-Pin',
    ]);
  });

  it('says what an HTTP caller can set, and in which headers', async () => {
    expect(await readConstant('clientOptions')).toMatchObject([
      { name: 'apiKey', callerHeader: 'x-acme-api-key', callerVariable: 'taken' },
    ]);
    expect(await readConstant('authorizationOptions')).toEqual({ bearer: 'apiKey', basic: null });
    expect(await readConstant('settingsHeaders')).toEqual({
      environment: 'x-stainless-mcp-client-envs',
      permissions: 'x-stainless-mcp-client-permissions',
    });
  });

  it('states the OAuth settings of the config, and neither without them', async () => {
    const request = buildMcpFileRequest(model);
    const oauthResourceMetadata = {
      authorizationServers: ['https://auth.acme.example'],
      scopesSupported: ['read'],
    };
    const oauthAuthorizationFlow = { tokenUrl: null, authorizationUrl: null, scopes: [] };
    const mcpServer = { ...defaultMcpServer, oauthResourceMetadata, oauthAuthorizationFlow };
    const [file] = await service.buildFiles({ ...request, mcpServer });

    expect(file?.content).toContain(
      `OAuthSettings | null = ${JSON.stringify(oauthResourceMetadata)};`,
    );
    expect(file?.content).toContain('isAuthorizationFlowConfigured: boolean = true;');
    expect(await readConstant('oauthSettings')).toBeNull();
    expect(await readConstant('isAuthorizationFlowConfigured')).toBe(false);
  });

  it('states the API name and the instructions of the config', async () => {
    const request = buildMcpFileRequest(model);
    const buildContent = async (instructions: string | null): Promise<string | undefined> => {
      const mcpServer = { ...defaultMcpServer, instructions };
      return (await service.buildFiles({ ...request, mcpServer }))[0]?.content;
    };

    expect(await buildContent(null)).toContain('apiName = "Acme";');
    expect(await buildContent(null)).toContain('string | undefined = undefined;');
    expect(await buildContent('Say "please".')).toContain(
      String.raw`string | undefined = "Say \"please\".";`,
    );
  });

  it('names a required option no variable can supply', async () => {
    const options = [apiKey, { ...apiKey, name: 'tenant_id', environmentVariable: null }];

    expect(await readConstant('unsuppliedOptions')).toEqual([]);
    expect(await readConstant('unsuppliedOptions', { options })).toEqual(['tenantID']);
  });
});
