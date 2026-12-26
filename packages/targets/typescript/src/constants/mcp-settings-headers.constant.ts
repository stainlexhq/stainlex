import type { IMcpSettingsHeaders } from '../interfaces/i-mcp-settings-headers.js';

/**
 * The headers in which a caller of the generated MCP server gives settings over HTTP (F31, M9 task 751).
 *
 * @remarks
 * UNCONFIRMED: the names, kept in this one place, are meant to be those that existing MCP clients already send.
 */
export const mcpSettingsHeaders: IMcpSettingsHeaders = {
  environment: 'x-stainless-mcp-client-envs',
  permissions: 'x-stainless-mcp-client-permissions',
};
