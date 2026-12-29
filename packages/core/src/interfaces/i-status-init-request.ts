import type { IStatusInitOptions } from '@stainlex/status';

import type { IStoreKey } from './i-store-key.js';

/** What `status init` asks for (F50, design appendix §C). */
export interface IStatusInitRequest extends IStatusInitOptions {
  /**
   * Asks the person for the key of an `s3://` store. Called once at most, after the options and the folder are found
   * right, and only when no variable of the key is set; `null` when there is nobody to ask.
   */
  askStoreKey: (() => Promise<IStoreKey>) | null;
}
