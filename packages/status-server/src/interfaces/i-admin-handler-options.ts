import type { IStatusDatabase } from '@stainlex/status';

import type { IRequestHandlerOptions } from './i-request-handler-options.js';

/** What the admin needs to know of the host it runs on (F50, design part 1 §3). */
export interface IAdminHandlerOptions extends IRequestHandlerOptions {
  /** The status database, opened and with the schema of this release. */
  database: IStatusDatabase;
  /** `adminUrl` of `status.yml`: the only address whose pages may change anything. */
  adminUrl: string;
}
