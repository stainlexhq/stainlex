import type { IFormatter } from '@stainlex/writer-kit';

import type { FileHeaderService } from '../services/file-header.service.js';
import type { ResourceLayoutService } from '../services/resource-layout.service.js';
import type { TypeScriptNamingService } from '../services/typescript-naming.service.js';

/** The TypeScript target's services the MCP module is wired with, so both packages share one of each (F31). */
export interface IMcpModuleParts {
  /** Renders the generated-file header. */
  fileHeaderService: FileHeaderService;
  /** Formats the TypeScript files. */
  formatter: IFormatter;
  /** Lists the resources and methods the SDK has. */
  resourceLayoutService: ResourceLayoutService;
  /** Cases names as the SDK's own writer does, for the server files that call the SDK. */
  typeScriptNamingService: TypeScriptNamingService;
}
