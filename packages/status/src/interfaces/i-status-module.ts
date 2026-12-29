import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { EmergencyPublishService } from '../services/emergency-publish.service.js';
import type { PublishPassService } from '../services/publish-pass.service.js';
import type { IEmergencyParts } from './i-emergency-parts.js';
import type { IPublishPassParts } from './i-publish-pass-parts.js';
import type { IStatusContentServices } from './i-status-content-services.js';
import type { IStatusPageServices } from './i-status-page-services.js';
import type { IStatusStore } from './i-status-store.js';

/**
 * What `createStatusModule` gives (F50, design part 1 §3).
 *
 * @remarks
 * The services join it task by task. It holds no database itself, because writing without the admin has none.
 */
export interface IStatusModule {
  /**
   * Makes the services that read and write an open status database (F50, design part 1 §4.2).
   *
   * @param database - the open database, its schema up to date.
   * @returns the store; whoever opened the database gives this to the other services, never the database.
   */
  createStore(database: IStatusDatabase): IStatusStore;

  /**
   * Makes the services that read and change what the page shows (F50, design part 1 §4.3).
   *
   * @param store - the store of the open database.
   * @returns the services.
   */
  createContentServices(store: IStatusStore): IStatusContentServices;

  /**
   * Makes the publisher of one page (F50, design part 1 §5.1).
   *
   * @param pass - the store of the open database, the public store and the page.
   * @returns the publishing pass, to run after a change and once a minute.
   */
  createPublishPass(pass: IPublishPassParts): PublishPassService;

  /**
   * Makes what puts changes on the page without the admin (F50, design part 1 §5.4). It needs the public store and nothing
   * else.
   *
   * @param emergency - the public store, the compiled schemas and the settings.
   * @returns the writer, for one command.
   */
  createEmergencyPublisher(emergency: IEmergencyParts): EmergencyPublishService;

  /**
   * Makes the services that draw the public page from its model (F50, design part 3 §11). They need no database, so the CLI
   * draws the same page without the admin.
   *
   * @returns the services.
   */
  createPageServices(): IStatusPageServices;
}
