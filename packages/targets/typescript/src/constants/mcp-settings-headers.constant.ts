import type { IMcpSettingsHeaders } from '../interfaces/i-mcp-settings-headers.js';

/**
 * The headers in which a caller of the generated MCP server gives settings over HTTP (F31, M9 task 751).
 *
 * @remarks
 * The names, kept in this one place, are those that existing MCP clients already send: the README of a Stainless-generated MCP
 * server documents both (`mux-ts` at 39adf9c0, `packages/mcp-server/README.md:98-99`, read 2026-12-27).
 */
export const mcpSettingsHeaders: IMcpSettingsHeaders = {
  environment: 'x-stainless-mcp-client-envs',
  permissions: 'x-stainless-mcp-client-permissions',
};
