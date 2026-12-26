import type { ISdkJsonDeclarationWriter } from '@stainlex/writer-kit';

import type { LiteralTypeService } from '../services/literal-type.service.js';
import type { McpReadmeService } from '../services/mcp-readme.service.js';
import type { NamingOverrideService } from '../services/naming-override.service.js';
import type { TypeScriptApiMdLineService } from '../services/typescript-api-md-line.service.js';

/**
 * The writer services `TypeScriptLanguageProfile` answers through besides its naming and layout
 * services, which are the writer's own instances.
 */
export interface ITypeScriptLanguageProfileParts {
  /** Writes literals escaped as the writer's own are. */
  literalTypeService: LiteralTypeService;
  /** Writes the method entries of `api.md`. */
  typeScriptApiMdLineService: TypeScriptApiMdLineService;
  /** Renames the models a `typescript` `type_name` renames, as the writer does. */
  namingOverrideService: NamingOverrideService;
  /** Writes the SDKJSON declarations from the source the writer writes (M20 task 1570). */
  declarationWriter: ISdkJsonDeclarationWriter;
  /** Writes the README's MCP Server section. */
  mcpReadmeService: McpReadmeService;
}
