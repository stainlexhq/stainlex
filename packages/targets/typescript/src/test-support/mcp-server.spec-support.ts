import {
  CredentialRole,
  type IClientOptionModel,
  type IMcpServerModel,
  type ISdkModel,
  PrimitiveKind,
} from '@stainlex/sdk-model';
import type { ISdkJson } from '@stainlex/writer-kit';

import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';

/** An SDKJSON that describes nothing, for the specs of files that do not read it. */
export const emptySdkJson: ISdkJson = {
  name: 'acme',
  kind: 'spec',
  security_schemes: [],
  resources: {},
  diagnostics: {},
  metadata: {},
  readme: {},
  decls: {},
  snippets: {},
  snippetResponses: {},
  docs: { languages: [] },
};

/** The MCP server of `mcp_server: { package_name: acme-mcp }`, every other key at its default. */
export const defaultMcpServer: IMcpServerModel = {
  packageName: 'acme-mcp',
  isCodeToolEnabled: true,
  isDocsToolEnabled: true,
  isCloudflareWorkerGenerated: false,
  instructions: null,
  oauthResourceMetadata: null,
  oauthAuthorizationFlow: null,
  codePermissions: {
    isHttpGetAllowed: null,
    allowedMethodPatterns: null,
    blockedMethodPatterns: [],
  },
  docker: null,
};

/**
 * Builds what an MCP file builder reads.
 *
 * @param model - the SDK model.
 * @returns the request, with the default server and an empty SDKJSON.
 */
export function buildMcpFileRequest(model: ISdkModel): IMcpServerFileRequest {
  return { mcpServer: defaultMcpServer, model, sdkJson: emptySdkJson };
}

/** A credential option as a spec writes it: its name, the variable it is read from and its description. */
export type CredentialOptionEntry = readonly [string, string, string | null];

/**
 * Builds a model whose client has one credential option per entry, so a spec can give them hostile names.
 *
 * @param model - the model to start from.
 * @param entries - each option's name, environment variable and description.
 * @returns the model with those options in place of the client's own.
 */
export function withCredentialOptions(
  model: ISdkModel,
  entries: readonly CredentialOptionEntry[],
): ISdkModel {
  const options = entries.map(([name, environmentVariable, description]): IClientOptionModel => ({
    name,
    type: PrimitiveKind.string,
    environmentVariable,
    securitySchemeName: 'Auth',
    credentialRole: CredentialRole.value,
    isRequired: true,
    isRequiredInTests: false,
    isSetInTestClient: false,
    description,
    example: null,
    serverVariable: null,
    defaultValue: null,
    transport: null,
  }));
  return { ...model, client: { ...model.client, options } };
}

/**
 * Adds what a server can need besides its credentials: a required option that is none, one with a default, and a base
 * URL that the API does not state.
 *
 * @param model - the model to start from, whose client has an option.
 * @returns the model with `org_id` (`ACME_ORG_ID`) and `region` (`ACME_REGION`), and no environment.
 */
export function withRequiredSettings(model: ISdkModel): ISdkModel {
  const [option] = model.client.options;
  if (option === undefined) {
    throw new Error('the model has no option to copy');
  }
  const plain = { ...option, securitySchemeName: null, credentialRole: null, isRequired: true };
  const options = [
    ...model.client.options,
    { ...plain, name: 'org_id', environmentVariable: 'ACME_ORG_ID' },
    { ...plain, name: 'region', environmentVariable: 'ACME_REGION', defaultValue: 'eu' },
  ];
  return { ...model, client: { ...model.client, options, environments: [] } };
}
