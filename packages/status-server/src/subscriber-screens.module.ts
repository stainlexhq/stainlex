import { type IStatusStore, SuppressionService } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { IAdminHandlerOptions } from './interfaces/i-admin-handler-options.js';
import type { IComponentScreenTools } from './interfaces/i-component-screen-tools.js';
import type { Route } from './interfaces/i-route.js';
import type { ISubscriberHostTools } from './interfaces/i-subscriber-host-tools.js';
import type { ISecretSource } from './ports/secret-source.port.js';
import { ImportConsentService } from './services/import-consent.service.js';
import { ImportLeaseService } from './services/import-lease.service.js';
import { QueueScreenService } from './services/queue-screen.service.js';
import type { SendSwitchService } from './services/send-switch.service.js';
import { SubscriberArrivalService } from './services/subscriber-arrival.service.js';
import { SubscriberChangeService } from './services/subscriber-change.service.js';
import { SubscriberChoiceService } from './services/subscriber-choice.service.js';
import { SubscriberContentService } from './services/subscriber-content.service.js';
import { SubscriberCsvService } from './services/subscriber-csv.service.js';
import { SubscriberExportService } from './services/subscriber-export.service.js';
import { SubscriberListImportService } from './services/subscriber-list-import.service.js';
import { SubscriberListService } from './services/subscriber-list.service.js';
import { SubscriberPersonService } from './services/subscriber-person.service.js';
import { SubscriberRecordService } from './services/subscriber-record.service.js';
import { SubscriberScreenService } from './services/subscriber-screen.service.js';

/** What the services take the time and new ids from. */
interface ISubscriberToolSources {
  readonly clock: IClock;
  readonly random: IRandom;
}

/** The same, with what makes the tokens of new subscribers. */
interface ISubscriberHostToolSources extends ISubscriberToolSources {
  readonly secretSource: ISecretSource;
}

/**
 * Builds what finds, exports and changes subscribers, for the screen and for the commands on the host.
 *
 * @param store - the store of the open status database.
 * @param parts - the only sources of now and of ids.
 * @returns the services.
 */
export function createSubscriberTools(
  store: IStatusStore,
  { clock, random }: ISubscriberToolSources,
): Omit<ISubscriberHostTools, 'imports'> {
  return {
    lists: new SubscriberListService(store.reader),
    changes: new SubscriberChangeService(store, new SuppressionService(store, clock)),
    exports: new SubscriberExportService(store, random),
  };
}

/**
 * Builds the same for the commands on the host, with what imports a list.
 *
 * @param store - the store of the open status database.
 * @param sources - the only sources of now, of ids and of secrets.
 * @returns the services.
 */
export function createSubscriberHostTools(
  store: IStatusStore,
  sources: ISubscriberHostToolSources,
): ISubscriberHostTools {
  const { clock, random, secretSource } = sources;
  return {
    ...createSubscriberTools(store, sources),
    imports: new SubscriberListImportService({
      ...{ store, clock, random },
      arrivals: new SubscriberArrivalService(store, clock, secretSource, null),
      importLease: new ImportLeaseService(store.leases),
      lists: new SubscriberCsvService({ consents: new ImportConsentService(), clock, random }),
    }),
  };
}

/**
 * Builds the screen of the subscribers (F50, design appendix §D, screen 10).
 *
 * @param options - what the host sets.
 * @param sendSwitch - knows whether mail to subscribers goes out.
 * @param tools - what every screen is drawn with.
 * @param random - for the ids of what is logged.
 * @returns its lines for the route table.
 */
export function createSubscriberScreenRoutes(
  { publicUrl, store }: IAdminHandlerOptions,
  sendSwitch: SendSwitchService | null,
  { changeForms, clock, forms, pages }: IComponentScreenTools,
  random: IRandom,
): readonly Route[] {
  const { reader } = store;
  const choices = new SubscriberChoiceService(reader);
  return new SubscriberScreenService({
    ...{ pages, changeForms, clock },
    ...createSubscriberTools(store, { clock, random }),
    // The admin only reads with it, so the address of the page, which a changed choice notes, is not used.
    records: new SubscriberRecordService(store, clock, publicUrl ?? '', choices),
    queue: new QueueScreenService(reader, sendSwitch),
    content: new SubscriberContentService(forms),
    personContent: new SubscriberPersonService(forms, changeForms),
  }).buildRoutes();
}
