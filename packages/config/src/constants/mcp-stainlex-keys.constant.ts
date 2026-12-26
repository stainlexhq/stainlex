import type { IStainlexKeySet } from '../interfaces/i-stainlex-key-set.js';

/**
 * The MCP server key that public Stainless configs set and no Stainless document or schema mentions (F31, D198),
 * so it is registered here rather than in the Stainless schema, which is held to Stainless's own capture.
 *
 * @remarks
 * `enable_all_resources` is honoured by doing nothing: `McpServerKeyReportService` notes it as deprecated.
 */
export const mcpStainlexKeys: IStainlexKeySet = {
  feature: 'F31',
  keys: [
    {
      keyPattern: 'targets.typescript.options.mcp_server.enable_all_resources',
      schema: {
        type: 'boolean',
        description: 'Deprecated: has no effect; endpoint tools expose every method.',
      },
      isHonoured: true,
    },
  ],
};
