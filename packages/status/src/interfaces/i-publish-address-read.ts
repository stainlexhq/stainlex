import type { IDiagnostic } from '@stainlex/diagnostics';

/** What reading `publishTo` alone gives (F50, design part 1 §5.4). */
export interface IPublishAddressRead {
  /** The public store, or `null` when `publishTo` itself is missing or wrong. */
  publishTo: string | null;
  /** The faults of `publishTo`, and of nothing else; empty when there is an address. */
  diagnostics: readonly IDiagnostic[];
}
