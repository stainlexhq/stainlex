import type { IStatusModule } from './interfaces/i-status-module.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import { IncidentMarkdownService } from './services/incident-markdown.service.js';
import { MailHtmlService } from './services/mail-html.service.js';
import { MailTextService } from './services/mail-text.service.js';
import { PageScriptService } from './services/page-script.service.js';
import { PageTimeService } from './services/page-time.service.js';
import { SiteDocumentService } from './services/site-document.service.js';
import { SubscriberMailService } from './services/subscriber-mail.service.js';
import { createStatusClockServices } from './status-clock.module.js';
import { createStatusContentServices } from './status-content.module.js';
import { createChangeRehearsal, createEmergencyPublisher } from './status-emergency.module.js';
import {
  createPagePreview,
  createPublishPass,
  createStorePublish,
} from './status-publish.module.js';
import { createStatusPageServices } from './status-page.module.js';
import { createRestoreCatchUp } from './status-restore.module.js';
import { createStatusStore } from './status-store.module.js';

/**
 * Builds the status page's rules, renderer and publisher from their parts (F50, design part 1 §3).
 *
 * @param parts - the bound ports the services read.
 * @returns the module; later tasks add the other services.
 */
export function createStatusModule(parts: IStatusModuleParts): IStatusModule {
  const pages = createStatusPageServices();
  const documentSource = new SiteDocumentService(pages, new PageScriptService());
  return {
    createStore: (database) => createStatusStore(database, parts),
    createContentServices: (store) => createStatusContentServices(store, parts),
    createClockServices: (store, gate) => createStatusClockServices(store, gate, parts),
    createPublishPass: (pass) => createPublishPass(pass, documentSource, parts),
    createStorePublish: () => createStorePublish(documentSource, parts),
    createEmergencyPublisher: (emergency) =>
      createEmergencyPublisher(emergency, documentSource, parts),
    createChangeRehearsal: (generator) => createChangeRehearsal(generator, parts),
    createRestoreCatchUp: (catchUp) => createRestoreCatchUp(catchUp, parts),
    createPageServices: createStatusPageServices,
    createSubscriberMails: () =>
      new SubscriberMailService(
        new PageTimeService(),
        new MailHtmlService(new IncidentMarkdownService()),
        new MailTextService(),
      ),
    createPagePreview: (store) => createPagePreview(store, pages, parts.clock),
  };
}
