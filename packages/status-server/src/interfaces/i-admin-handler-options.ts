import type { IStatusSignInConfig, IStatusStore } from '@stainlex/status';
import type { CustomFetch } from 'openid-client';

import type { IAdminMailOptions } from './i-admin-mail-options.js';
import type { IRequestHandlerOptions } from './i-request-handler-options.js';

/** What the admin needs to know of the host it runs on (F50, design part 1 §3). */
export interface IAdminHandlerOptions extends IRequestHandlerOptions {
  /** The store of the open status database, which has the schema of this release. */
  store: IStatusStore;
  /** `adminUrl` of `status.yml`: the only address whose pages may change anything. */
  adminUrl: string;
  /** `publicUrl` of `status.yml`, where the menu's link to the public page goes; `null` when it does not say. */
  publicUrl: string | null;
  /** `signIn` of `status.yml`, the parts that are on; without it only the link of the host signs in. */
  signIn?: IStatusSignInConfig | undefined;
  /** `monitorHistory` of `status.yml`, for what the screens say about the monitor; without it none is read. */
  monitorHistory?: readonly string[] | undefined;
  /** How mail goes out; without it nobody gets a sign-in link by email. */
  mail?: IAdminMailOptions | null;
  /** Another `fetch` than the platform's for the calls to the sign-in providers, for a test. */
  fetchFromProvider?: CustomFetch;
}
