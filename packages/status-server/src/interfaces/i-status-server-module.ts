import type { IStatusStore } from '@stainlex/status';

import type { RequestHandlerService } from '../services/request-handler.service.js';
import type { SignInLinkService } from '../services/sign-in-link.service.js';
import type { IAdminHandlerOptions } from './i-admin-handler-options.js';

/** What `createStatusServerModule` gives (F50, design part 1 §3). */
export interface IStatusServerModule {
  /**
   * Builds the handler of the admin port, with every route of the admin.
   *
   * @param options - what the host sets.
   * @returns the handler, which a server of the platform calls for each request.
   */
  createAdminHandler(options: IAdminHandlerOptions): Promise<RequestHandlerService>;

  /**
   * Builds the maker of sign-in links, for the command on the host.
   *
   * @param store - the store of the open status database.
   * @returns the service. It needs no running admin.
   */
  createSignInLinkService(store: IStatusStore): SignInLinkService;
}
