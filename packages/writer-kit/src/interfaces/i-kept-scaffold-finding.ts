import type { IDiagnostic } from '@stainlex/diagnostics';

/** What a target says about the user's version of one of its scaffold files (M20 task 1554). */
export type IKeptScaffoldFinding = Pick<IDiagnostic, 'code' | 'severity' | 'message' | 'fix'>;
