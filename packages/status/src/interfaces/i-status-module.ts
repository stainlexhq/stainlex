import type { ICatchUpGate } from '../ports/catch-up-gate.port.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { ChangeRehearsalService } from '../services/change-rehearsal.service.js';
import type { EmergencyPublishService } from '../services/emergency-publish.service.js';
import type { PagePreviewService } from '../services/page-preview.service.js';
import type { PublishPassService } from '../services/publish-pass.service.js';
import type { RestoreCatchUpService } from '../services/restore-catch-up.service.js';
import type { StorePublishService } from '../services/store-publish.service.js';
import type { SubscriberMailService } from '../services/subscriber-mail.service.js';
import type { IEmergencyParts } from './i-emergency-parts.js';
import type { IPublishPassParts } from './i-publish-pass-parts.js';
import type { IRestoreCatchUpParts } from './i-restore-catch-up-parts.js';
import type { IStatusClockServices } from './i-status-clock-services.js';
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
   * Makes the services that change the page and tell the team as time goes by (F50, design part 2 §7 and §8.2).
   *
   * @param store - the store of the open database.
   * @param gate - says whether the clock may change the page now.
   * @returns the services, to use once a minute.
   */
  createClockServices(store: IStatusStore, gate: ICatchUpGate): IStatusClockServices;

  /**
   * Makes the publisher of one page (F50, design part 1 §5.1).
   *
   * @param pass - the store of the open database, the public store and the page.
   * @returns the publishing pass, to run after a change and once a minute.
   */
  createPublishPass(pass: IPublishPassParts): PublishPassService;

  /**
   * Makes what publishes the page once for a command on the host (F50, design appendix §C).
   *
   * @returns the service.
   */
  createStorePublish(): StorePublishService;

  /**
   * Makes what puts changes on the page without the admin (F50, design part 1 §5.4). It needs the public store and nothing
   * else.
   *
   * @param emergency - the public store, the compiled schemas and the settings.
   * @returns the writer, for one command.
   */
  createEmergencyPublisher(emergency: IEmergencyParts): EmergencyPublishService;

  /**
   * Makes what works out a change of a page that the admin keeps, before it is sent there (F50, design appendix §C).
   *
   * @param generator - the version of stainlex.
   * @returns the service, which reads and writes nothing.
   */
  createChangeRehearsal(generator: string): ChangeRehearsalService;

  /**
   * Makes what catches a restored database up with the public page (F50, design part 3 §16.2).
   *
   * @param catchUp - the store of the open database, the public store and the compiled schema of its model.
   * @returns the service. Ask it before each pass.
   */
  createRestoreCatchUp(catchUp: IRestoreCatchUpParts): RestoreCatchUpService;

  /**
   * Makes the services that draw the public page from its model (F50, design part 3 §11). They need no database, so the CLI
   * draws the same page without the admin.
   *
   * @returns the services.
   */
  createPageServices(): IStatusPageServices;

  /**
   * Makes what writes the emails to subscribers (F50, design part 2 §10.2).
   *
   * @returns the service, which reads and sends nothing.
   */
  createSubscriberMails(): SubscriberMailService;

  /**
   * Makes what draws the front page with settings that are not saved (F50, design appendix §D, screen 8).
   *
   * @param store - the store of the open database.
   * @returns the preview.
   */
  createPagePreview(store: IStatusStore): PagePreviewService;
}
