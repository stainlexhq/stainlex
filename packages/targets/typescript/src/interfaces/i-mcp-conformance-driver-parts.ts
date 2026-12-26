import type { McpNamingService } from '../services/mcp-naming.service.js';
import type { TypeScriptConformanceDriver } from '../services/typescript.conformance-driver.js';

/** The services the MCP conformance driver writes its files with (F31, M9 task 762). */
export interface IMcpConformanceDriverParts {
  /** Maps a scenario's neutral method names to the SDK's, and lists the template files both drivers share. */
  typeScriptConformanceDriver: TypeScriptConformanceDriver;
  /** Names the variable the server reads the API's base URL from. */
  mcpNamingService: McpNamingService;
}
