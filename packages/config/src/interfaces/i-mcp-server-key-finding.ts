import type { IDiagnostic } from '@stainlex/diagnostics';

/** A finding about one `mcp_server` key, before it is placed in the config (F31, D198). */
export interface IMcpServerKeyFinding extends Pick<
  IDiagnostic,
  'code' | 'severity' | 'message' | 'fix'
> {
  /** The full path of the key, as the config spells its target. */
  keyPath: string;
}
