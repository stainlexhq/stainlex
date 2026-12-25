import type { IMcpServerModel, ISdkModel } from '@stainlex/sdk-model';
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
