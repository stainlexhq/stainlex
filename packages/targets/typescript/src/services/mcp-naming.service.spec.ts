import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CredentialRole,
  type IClientModel,
  type IClientOptionModel,
  type ISdkModel,
  PrimitiveKind,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { mcpServerTemplates } from '../constants/mcp-server-templates.constant.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { buildMcpFileRequest } from '../test-support/mcp-server.spec-support.js';
import { McpNamingService } from './mcp-naming.service.js';
import { McpRuntimeFilesService } from './mcp-runtime-files.service.js';

const mcpNamingService = new McpNamingService();

let model: ISdkModel;

beforeAll(async () => {
  model = await buildAcmeFixtureModel();
});

/** Builds a client with one option per entry: its name, its variable and its part in a credential. */
function buildClient(
  options: ReadonlyArray<readonly [string, string | null, CredentialRole | null]>,
): IClientModel {
  return {
    ...model.client,
    options: options.map(([name, environmentVariable, credentialRole]): IClientOptionModel => ({
      name,
      type: PrimitiveKind.string,
      environmentVariable,
      securitySchemeName: credentialRole === null ? null : 'Auth',
      credentialRole,
      isRequired: true,
      isRequiredInTests: false,
      isSetInTestClient: false,
      description: null,
      example: null,
      serverVariable: null,
      defaultValue: null,
      transport: null,
    })),
  };
}

describe('McpNamingService (F31, M9 task 742)', () => {
  it('names stainless_api_sdk_api from @stainless-api/sdk', () => {
    expect(mcpNamingService.toServerName('@stainless-api/sdk')).toBe('stainless_api_sdk_api');
  });

  it('names coingecko_coingecko_typescript_api', () => {
    expect(mcpNamingService.toServerName('@coingecko/coingecko-typescript')).toBe(
      'coingecko_coingecko_typescript_api',
    );
  });

  it('names the bundle after the server (R90)', () => {
    expect(mcpNamingService.toBundleFileName(model)).toBe('acme_api.mcpb');
  });

  it('separates words at any character a package name may hold, never twice', () => {
    expect(mcpNamingService.toServerName('acme')).toBe('acme_api');
    expect(mcpNamingService.toServerName('@acme.io/my-sdk.v2')).toBe('acme_io_my_sdk_v2_api');
  });

  it('names the server for claude mcp add after the MCP package', () => {
    expect(mcpNamingService.toClaudeName('@runloop/api-client-mcp')).toBe(
      'runloop_api_client_mcp_api',
    );
  });

  it('lists each credential variable once, in client-option order', () => {
    const client = buildClient([
      ['token_secret', 'MUX_TOKEN_SECRET', CredentialRole.password],
      ['region', 'MUX_REGION', null],
      ['token_id', 'MUX_TOKEN_ID', CredentialRole.username],
      ['signing_key', null, CredentialRole.value],
      ['legacy_id', 'MUX_TOKEN_ID', CredentialRole.value],
    ]);

    expect(mcpNamingService.listCredentialVariables(client)).toEqual([
      'MUX_TOKEN_SECRET',
      'MUX_TOKEN_ID',
    ]);
  });
});

describe('McpNamingService settings', () => {
  it('lists each credential, what else is required and the base URL without a default, once', () => {
    const client = buildClient([
      ['token_id', 'MUX_TOKEN_ID', CredentialRole.username],
      ['org_id', 'MUX_ORG_ID', null],
      ['legacy_id', 'MUX_TOKEN_ID', CredentialRole.value],
      ['region', null, null],
    ]);
    const listVariables = (source: typeof client): string[] =>
      mcpNamingService.listSettings(source).map(({ environmentVariable }) => environmentVariable);

    expect(
      listVariables({ ...client, environments: [], environmentVariablePrefix: 'MUX' }),
    ).toEqual(['MUX_TOKEN_ID', 'MUX_ORG_ID', 'MUX_BASE_URL']);
    const options = client.options.map((option) => ({ ...option, isRequired: false }));
    expect(listVariables({ ...client, options })).not.toContain('MUX_ORG_ID');
    expect(listVariables({ ...client, options })).toContain('MUX_TOKEN_ID');
  });
});

describe('McpNamingService credential headers', () => {
  it.each([
    ['MUX', 'token_id', 'x-mux-token-id'],
    ['MY_API', 'api_key', 'x-my-api-api-key'],
  ])('names the header of %s %s after the client prefix and the option', (prefix, name, header) => {
    const client = {
      // The variable does not start with the prefix, so the header is not taken from it.
      ...buildClient([[name, 'OTHER_VARIABLE', CredentialRole.value]]),
      environmentVariablePrefix: prefix,
    };
    const [option] = client.options;

    expect(option && mcpNamingService.toCredentialHeader(client, option)).toBe(header);
  });
});

describe('McpRuntimeFilesService', () => {
  it('writes the server name of the SDK package in place of its placeholder', async () => {
    const runtimeDirectory = mkdtempSync(join(tmpdir(), 'stainlex-mcp-name-'));
    try {
      mkdirSync(join(runtimeDirectory, 'mcp-server'));
      writeFileSync(join(runtimeDirectory, 'mcp-server/a.ts'), "name('stainlex-mcp-server')");
      const service = new McpRuntimeFilesService(
        mcpServerTemplates,
        mcpNamingService,
        runtimeDirectory,
      );
      const [file] = await service.buildFiles(buildMcpFileRequest(model));

      expect(file?.content).toBe('name("acme_api")');
    } finally {
      rmSync(runtimeDirectory, { recursive: true, force: true });
    }
  });
});
