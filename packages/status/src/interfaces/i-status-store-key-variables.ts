import type { IStoreKeyVariables } from './i-store-key-variables.js';

/**
 * The variables of the three stores (F50, design appendix §B, X-1). Core gives them from the one table the S3 clients
 * read, so `.env` cannot name another set.
 */
export interface IStatusStoreKeyVariables {
  /** The set of `publishTo`. */
  readonly page: IStoreKeyVariables;
  /** The set of `backupTo`. */
  readonly backup: IStoreKeyVariables;
  /** The set of `monitorHistory`. */
  readonly monitorHistory: IStoreKeyVariables;
}
