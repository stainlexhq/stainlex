import type { IDiagnostic } from '@stainlex/diagnostics';

/** What the unhonoured-key report says about one key, before its location and target are added. */
export type IUnhonouredKeyFinding = Pick<
  IDiagnostic,
  'code' | 'severity' | 'message' | 'fix' | 'detail'
>;
