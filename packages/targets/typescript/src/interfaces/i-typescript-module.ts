import type { CodeSnippetService } from '@stainlex/writer-kit';

import type { McpConformanceDriver } from '../services/mcp.conformance-driver.js';
import type { PrettierFormatter } from '../services/prettier.formatter.js';
import type { TypeScriptConformanceDriver } from '../services/typescript.conformance-driver.js';
import type { TypeScriptNamingService } from '../services/typescript-naming.service.js';
import type { TypeScriptWriter } from '../services/typescript.writer.js';

/**
 * The services the target-typescript package wires up, handed to the composition root.
 */
export interface ITypescriptModule {
  /** The `typescript` target writer, to register with the target writer registry. */
  typeScriptWriter: TypeScriptWriter;
  /** The formatter the writer uses, for anything else that writes files in the SDK's layout. */
  prettierFormatter: PrettierFormatter;
  /**
   * The naming service the writer cases names with, for the README, which must case them the same
   * way.
   */
  typeScriptNamingService: TypeScriptNamingService;
  /**
   * The `typescript` conformance driver (F20, D69): its files, compile command and run command for
   * one fixture SDK, with names mapped by the writer's own services.
   */
  typeScriptConformanceDriver: TypeScriptConformanceDriver;
  /** The `mcp` conformance driver (F31, M9 task 762), which runs the generated MCP server. */
  mcpConformanceDriver: McpConformanceDriver;
  /** Renders each method's TypeScript snippet (F36, D173), reading values as the generated tests do. */
  codeSnippetService: CodeSnippetService;
}
