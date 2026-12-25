import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import { ApiClientError, type ApiClientSource } from './api-client';
import { type McpTool, toErrorResult } from './mcp-tool';
import type { CallPolicy } from './methods-resolver';

/**
 * Creates the tool that runs code against the API.
 *
 * @param policy which calls the code may make.
 * @param clientSource gives the API client, on the first call that needs it.
 */
export function createCodeTool(policy: CallPolicy, clientSource: ApiClientSource): McpTool {
  return {
    definition: {
      name: 'execute',
      description: 'Runs TypeScript code that calls the API through a ready-made SDK client.',
      inputSchema: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'The TypeScript code to run.' },
        },
        required: ['code'],
      },
    },
    call: (): CallToolResult => {
      if (policy.allowedMethods.length === 0) {
        return toErrorResult(
          'The permissions of this server let code call no method of the API. Ask whoever runs the server to check --code-allowed-methods, --code-blocked-methods and --code-allow-http-gets, and the permissions it was generated with.',
        );
      }
      try {
        clientSource.getClient();
      } catch (error) {
        if (error instanceof ApiClientError) {
          return toErrorResult(error.message);
        }
        throw error;
      }
      return toErrorResult(
        'Running code is not implemented in this version of the server. Call the API with its SDK or over HTTP instead.',
      );
    },
  };
}
