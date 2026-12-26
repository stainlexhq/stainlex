import {
  CredentialRole,
  type IClientOptionModel,
  type ISdkModel,
  type ISecuritySchemeModel,
  ModelNamingService,
  OptionTransportLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import { DiagnosticSeverity } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { mcpNoBearerMessage } from '../constants/mcp-no-bearer-message.constant.js';
import type { IMcpClientOption } from '../interfaces/i-mcp-client-option.js';
import { defaultMcpServer } from '../test-support/mcp-server.spec-support.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { McpCallerSettingsService } from './mcp-caller-settings.service.js';
import { McpNamingService } from './mcp-naming.service.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

/** What a caller of the generated MCP server's HTTP transport can set (F31, M9 task 751; R44, R74). */

const service = new McpCallerSettingsService(
  new TypeScriptNamingService(new ModelNamingService()),
  new McpNamingService(),
);

let model: ISdkModel;
let apiKey: IClientOptionModel;
let scheme: ISecuritySchemeModel;

beforeAll(async () => {
  model = await buildAcmeFixtureModel();
  const [option] = model.client.options;
  const [firstScheme] = model.client.securitySchemes;
  if (option === undefined || firstScheme === undefined) {
    throw new Error('the fixture has no credential');
  }
  apiKey = option;
  scheme = firstScheme;
});

const withClient = (client: Partial<ISdkModel['client']>): ISdkModel => ({
  ...model,
  client: { ...model.client, ...client },
});

/** Lists the fixture's credential and one more option, which is sent in a header, and gives the second. */
function describeOption(parts: Partial<IClientOptionModel>): IMcpClientOption | undefined {
  const option: IClientOptionModel = {
    ...apiKey,
    name: 'org_id',
    environmentVariable: 'ACME_ORG_ID',
    securitySchemeName: null,
    credentialRole: null,
    transport: { location: OptionTransportLocation.header, name: 'X-Org' },
    ...parts,
  };
  return service.listClientOptions(withClient({ options: [apiKey, option] }))[1];
}

describe('McpCallerSettingsService.listClientOptions', () => {
  it('gives a credential its header', () => {
    expect(service.listClientOptions(model)[0]).toMatchObject({
      name: 'apiKey',
      variable: 'ACME_API_KEY',
      callerHeader: 'x-acme-api-key',
      isCredential: true,
      callerVariable: 'taken',
    });
  });

  it('gives another option none, and says which header it is sent in', () => {
    expect(describeOption({})).toMatchObject({
      name: 'orgID',
      callerHeader: null,
      sentHeader: 'X-Org',
      isCredential: false,
      callerVariable: 'taken',
    });
  });

  it('counts an option that shares the variable of a credential as one', () => {
    expect(describeOption({ environmentVariable: 'ACME_API_KEY' })?.isCredential).toBe(true);
  });

  it('never lets a caller set where requests go, or the log level', () => {
    expect(describeOption({ serverVariable: 'org' })?.callerVariable).toBe('dropped');
    expect(describeOption({ environmentVariable: 'ACME_BASE_URL' })?.callerVariable).toBe(
      'dropped',
    );
    expect(describeOption({ environmentVariable: 'ACME_LOG' })?.callerVariable).toBe('dropped');
    const inUrl = { serverVariable: 'org', credentialRole: CredentialRole.value };
    expect(describeOption(inUrl)?.callerHeader).toBeNull();
  });

  it.each([
    [OptionTransportLocation.path, 'refused'],
    [OptionTransportLocation.body, 'refused'],
    [OptionTransportLocation.query, 'taken'],
  ])('says what becomes of a value sent in the %s', (location, expected) => {
    expect(describeOption({ transport: { location, name: 'org' } })).toMatchObject({
      sentHeader: null,
      callerVariable: expected,
    });
  });
});

describe('McpCallerSettingsService.findAuthorizationOptions', () => {
  const find = (
    kind: SecuritySchemeKind,
    roles: ReadonlyArray<readonly [string, CredentialRole]>,
    tokenUrl: string | null = null,
  ): ReturnType<McpCallerSettingsService['findAuthorizationOptions']> =>
    service.findAuthorizationOptions(
      withClient({
        securitySchemes: [{ ...scheme, kind, tokenUrl }],
        options: roles.map(([name, credentialRole]) => ({
          ...apiKey,
          name,
          securitySchemeName: scheme.name,
          credentialRole,
        })),
      }),
    );

  it('finds the token of a bearer or an OAuth2 scheme', () => {
    const token = [['access_token', CredentialRole.value]] as const;

    expect(find(SecuritySchemeKind.bearer, token)).toEqual({ bearer: 'accessToken', basic: null });
    expect(find(SecuritySchemeKind.oauth2, token)).toEqual({ bearer: 'accessToken', basic: null });
    // The client fetches this one itself.
    expect(find(SecuritySchemeKind.oauth2, token, '/token').bearer).toBeNull();
    expect(find(SecuritySchemeKind.apiKey, token)).toEqual({ bearer: null, basic: null });
  });

  it('finds the two options of a basic scheme, and none when one is missing', () => {
    const username = ['user', CredentialRole.username] as const;
    const password = ['pin', CredentialRole.password] as const;

    expect(find(SecuritySchemeKind.basic, [username, password])).toEqual({
      bearer: null,
      basic: { username: 'user', password: 'pin' },
    });
    expect(find(SecuritySchemeKind.basic, [username]).basic).toBeNull();
  });
});

describe('McpCallerSettingsService.listWarnings', () => {
  const withServer = (kind: SecuritySchemeKind, hasMetadata: boolean): ISdkModel => ({
    ...withClient({ securitySchemes: [{ ...scheme, kind }] }),
    typescriptTarget: {
      target: 'typescript',
      packageName: 'acme',
      mcpServer: {
        ...defaultMcpServer,
        oauthResourceMetadata: hasMetadata
          ? { authorizationServers: ['https://auth.acme.example'], scopesSupported: null }
          : null,
      },
    },
  });

  it('is an Error when callers sign in for a token that the API does not take', () => {
    expect(service.listWarnings(withServer(SecuritySchemeKind.apiKey, true))).toMatchObject([
      {
        code: 'MCP/OAuthWithoutBearer',
        severity: DiagnosticSeverity.error,
        configKeyPath: 'targets.typescript.options.mcp_server.oauth_resource_metadata',
        description: mcpNoBearerMessage,
      },
    ]);
  });

  it('is nothing with a bearer scheme, without the metadata, or without the server', () => {
    expect(service.listWarnings(withServer(SecuritySchemeKind.bearer, true))).toEqual([]);
    expect(service.listWarnings(withServer(SecuritySchemeKind.apiKey, false))).toEqual([]);
    expect(service.listWarnings(model)).toEqual([]);
  });
});
