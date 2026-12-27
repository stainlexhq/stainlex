import type { TypeScriptBaseWriterParts } from './interfaces/i-typescript-writer-parts.js';
import type { ITypescriptModule } from './interfaces/i-typescript-module.js';
import { McpConformanceDriver } from './services/mcp.conformance-driver.js';
import { McpNamingService } from './services/mcp-naming.service.js';
import { TypeScriptConformanceDriver } from './services/typescript.conformance-driver.js';
import type { TypeScriptNamingService } from './services/typescript-naming.service.js';

/**
 * Wires the target's conformance drivers: the SDK's (F20, D69), and that of the MCP server generated beside it,
 * which builds on the first one's name map and template (F31, M9 task 762).
 *
 * @param typeScriptNamingService - cases names as the writer does.
 * @param writerParts - the writer's own services, so the drivers name what it writes.
 * @returns both drivers.
 */
export function createConformanceDrivers(
  typeScriptNamingService: TypeScriptNamingService,
  writerParts: TypeScriptBaseWriterParts,
): Pick<ITypescriptModule, 'mcpConformanceDriver' | 'typeScriptConformanceDriver'> {
  const typeScriptConformanceDriver = new TypeScriptConformanceDriver(
    typeScriptNamingService,
    writerParts.resourceLayoutService,
    writerParts.memberExclusionService,
  );
  return {
    typeScriptConformanceDriver,
    mcpConformanceDriver: new McpConformanceDriver({
      typeScriptConformanceDriver,
      mcpNamingService: new McpNamingService(),
    }),
  };
}
