import type { RequestHandlerService } from '../services/request-handler.service.js';
import type { TeamAlertService } from '../services/team-alert.service.js';
import type { IRequestHandlerOptions } from './i-request-handler-options.js';
import type { ITeamAlertOptions } from './i-team-alert-options.js';

/** What `createStatusServerModule` gives (F50, design part 1 §3). */
export interface IStatusServerModule {
  /**
   * Builds the handler of the admin port, with every route of the admin.
   *
   * @param options - what the host sets.
   * @returns the handler, which a server of the platform calls for each request.
   */
  createAdminHandler(options: IRequestHandlerOptions): Promise<RequestHandlerService>;

  /**
   * Builds what tells the team, over the channels that `status.yml` switches on.
   *
   * @param options - the store, the configuration and what sends.
   * @returns the service every other part tells the team through; one is enough for a server.
   */
  createTeamAlertService(options: ITeamAlertOptions): TeamAlertService;
}
