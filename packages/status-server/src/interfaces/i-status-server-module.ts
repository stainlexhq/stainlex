import type { RequestHandlerService } from '../services/request-handler.service.js';
import type { IRequestHandlerOptions } from './i-request-handler-options.js';

/** What `createStatusServerModule` gives (F50, design part 1 §3). */
export interface IStatusServerModule {
  /**
   * Builds the handler of the admin port, with every route of the admin.
   *
   * @param options - what the host sets.
   * @returns the handler, which a server of the platform calls for each request.
   */
  createAdminHandler(options: IRequestHandlerOptions): Promise<RequestHandlerService>;
}
