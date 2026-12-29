import type { IStatusStore } from '@stainlex/status';

import type { IRequestHandlerOptions } from './i-request-handler-options.js';

/** What the admin needs to know of the host it runs on (F50, design part 1 §3). */
export interface IAdminHandlerOptions extends IRequestHandlerOptions {
  /** The store of the open status database, which has the schema of this release. */
  store: IStatusStore;
  /** `adminUrl` of `status.yml`: the only address whose pages may change anything. */
  adminUrl: string;
  /** `publicUrl` of `status.yml`, where the menu's link to the public page goes; `null` when it does not say. */
  publicUrl: string | null;
}
