import type {
  ICatchUpGate,
  IPublishTarget,
  IStatusSignInConfig,
  IStatusStore,
} from '@stainlex/status';
import type { CustomFetch } from 'openid-client';

import type { IAdminMailOptions } from './i-admin-mail-options.js';
import type { IRequestHandlerOptions } from './i-request-handler-options.js';

/** What the admin needs to know of the host it runs on (F50, design part 1 §3). */
export interface IAdminHandlerOptions extends IRequestHandlerOptions {
  /** The store of the open status database, which has the schema of this release. */
  store: IStatusStore;
  /** The store the page is published to, which also holds the team's logos and icon. */
  publishTarget: IPublishTarget;
  /** `adminUrl` of `status.yml`: the only address whose pages may change anything. */
  adminUrl: string;
  /** `publicUrl` of `status.yml`, where the menu's link to the public page goes; `null` when it does not say. */
  publicUrl: string | null;
  /** `signIn` of `status.yml`, the parts that are on; without it only the link of the host signs in. */
  signIn?: IStatusSignInConfig | undefined;
  /** How mail goes out; without it nobody gets a sign-in link by email. */
  mail?: IAdminMailOptions | null;
  /** Says whether the clock may change the page now, for the screens of the downtime. */
  catchUpGate: ICatchUpGate;
  /** Whether the team is told on any channel, so that a screen may say so. */
  isTeamTold: boolean;
  /** Another `fetch` than the platform's for the calls to the sign-in providers, for a test. */
  fetchFromProvider?: CustomFetch;
}
