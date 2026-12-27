import type { SchemaObject } from 'ajv';

import type { ConfigLoaderService } from '../services/config-loader.service.js';
import type { ConfigValidationService } from '../services/config-validation.service.js';
import type { DiagnosticIgnoreRuleService } from '../services/diagnostic-ignore-rule.service.js';
import type { EditionService } from '../services/edition.service.js';
import type { KeyOwnershipRegistryService } from '../services/key-ownership-registry.service.js';
import type { McpServerKeyReportService } from '../services/mcp-server-key-report.service.js';
import type { UnhonouredKeyReportService } from '../services/unhonoured-key-report.service.js';
import type { WorkspaceDiscoveryService } from '../services/workspace-discovery.service.js';
import type { WorkspaceFileWriterService } from '../services/workspace-file-writer.service.js';

/**
 * The services the config package wires up, handed to the composition root.
 */
export interface IConfigModule {
  /** Finds the config, specs and output paths of a run. */
  workspaceDiscoveryService: WorkspaceDiscoveryService;
  /** Writes the workspace file for `workspace init`. */
  workspaceFileWriterService: WorkspaceFileWriterService;
  /** Reads a config file and indexes its key positions. */
  configLoaderService: ConfigLoaderService;
  /** The schema of `stainlex.yml`: the Stainless schema with every registered stainlex key composed in. */
  stainlexConfigSchema: SchemaObject;
  /** Validates a loaded config against the bundled schema. */
  configValidationService: ConfigValidationService;
  /** Says which feature owns a key, and suggests the key a typo meant. */
  keyOwnershipRegistryService: KeyOwnershipRegistryService;
  /** Reads the `diagnostics.ignored` section as suppression rules. */
  diagnosticIgnoreRuleService: DiagnosticIgnoreRuleService;
  /** Resolves editions and says which edition switches are on. */
  editionService: EditionService;
  /** Says what the MCP server's keys that cannot be followed as written do instead (F31, D198). */
  mcpServerKeyReportService: McpServerKeyReportService;
  /** Reports every key stainlex does not honour or does not know (P1). */
  unhonouredKeyReportService: UnhonouredKeyReportService;
}
