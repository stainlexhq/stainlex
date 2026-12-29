import type { IDiagnostic } from '@stainlex/diagnostics';
import type { IPublishTarget } from '@stainlex/status';

/** One store of `status.yml` as `status doctor` tests it, with the variables of its own role (F50, X-1). */
export interface IDoctorStore {
  /** Its address, as `status.yml` has it. */
  address: string;
  /** Finds what can be known of its key without a call; `null` when nothing is wrong. */
  checkCredentials: () => IDiagnostic | null;
  /** Opens it. Every call it makes ends within a few seconds. */
  open: () => IPublishTarget;
  /**
   * Gives the web address that a file of the store has for somebody without a key; `null` for a folder, which has none.
   *
   * @param key - the file's key.
   */
  toKeylessAddress: (key: string) => string | null;
}

/** The stores of `status.yml`. */
export interface IDoctorStores {
  /** `publishTo`; `null` when a fault switches it off. */
  page: IDoctorStore | null;
  /** `backupTo`; `null` when it is not there or off. */
  backup: IDoctorStore | null;
  /** `monitorHistory`; none when it is not there or off. */
  monitorHistory: readonly IDoctorStore[];
}
