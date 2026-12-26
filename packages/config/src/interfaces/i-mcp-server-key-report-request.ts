import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { IConfigDocument } from './i-config-document.js';
import type { IStainlessConfig } from './i-stainless-config.js';

/** What one report of the MCP server's keys is asked for (F31, D198). */
export interface IMcpServerKeyReportRequest {
  /** The loaded config, which says where each key sits. */
  configDocument: IConfigDocument;
  /** The same config, validated, so `targets.node` is already read as `targets.typescript`. */
  config: IStainlessConfig;
  /** The targets the run generates; nothing is reported when `typescript` is not one of them. */
  generatedTargets: readonly string[];
  /** Receives the findings. */
  collector: DiagnosticCollector;
}
