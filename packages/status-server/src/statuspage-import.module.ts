import type { IStatusStore } from '@stainlex/status';

import type {
  IStatuspageImport,
  IStatuspageImportParts,
} from './interfaces/i-statuspage-import.js';
import { HtmlToMarkdownService } from './services/html-to-markdown.service.js';
import { ImageUploadService } from './services/image-upload.service.js';
import { ImportChoiceService } from './services/import-choice.service.js';
import { ImportComponentService } from './services/import-component.service.js';
import { ImportDowntimeService } from './services/import-downtime.service.js';
import { ImportFactsService } from './services/import-facts.service.js';
import { ImportImageService } from './services/import-image.service.js';
import { ImportIncidentService } from './services/import-incident.service.js';
import { ImportConsentService } from './services/import-consent.service.js';
import { ImportLeaseService } from './services/import-lease.service.js';
import { ImportLeaverService } from './services/import-leaver.service.js';
import { ImportPageService } from './services/import-page.service.js';
import { ImportPreviewService } from './services/import-preview.service.js';
import { ImportReaderService } from './services/import-reader.service.js';
import { ImportStagingService } from './services/import-staging.service.js';
import { ImportTemplateService } from './services/import-template.service.js';
import { ImportUptimeService } from './services/import-uptime.service.js';
import { ImportSubscriberService } from './services/import-subscriber.service.js';
import { ImportUptimeReaderService } from './services/import-uptime-reader.service.js';
import { pause } from './services/pause.function.js';
import { SubscriberArrivalService } from './services/subscriber-arrival.service.js';
import { SubscriberMergeService } from './services/subscriber-merge.service.js';
import { TeamImageService } from './services/team-image.service.js';

/**
 * Builds the import from Statuspage (F50, design part 3 §13).
 *
 * @param store - the status page's database.
 * @param parts - the calls, the public store, what writes the page, the clock and the randomness.
 * @returns what reads an account, what keeps it until the import ends, what says beforehand what the import will do, and what
 *   writes it.
 */
export function createStatuspageImport(
  store: IStatusStore,
  parts: IStatuspageImportParts,
): IStatuspageImport {
  const { clock, contents, httpRequester, random, secretSource } = parts;
  const { reader } = store;
  const staging = new ImportStagingService(store, clock, random);
  const uptimeReader = new ImportUptimeReaderService(staging, clock);
  const teamImages = new TeamImageService(parts.publishTarget);
  const uploads = new ImageUploadService(teamImages, parts.reportFailure);
  const { componentImports, eventImports, pageImports } = contents;
  const componentParts = { staging, componentImports, random };
  const texts = new HtmlToMarkdownService();
  const eventParts = { staging, eventImports, texts, random };
  const choices = new ImportChoiceService(staging);
  const people = new SubscriberMergeService(reader, contents.importMerges, clock);
  const subscribers = new ImportSubscriberService(
    {
      ...{ store, staging, choices, clock, random, consents: new ImportConsentService() },
      arrivals: new SubscriberArrivalService(store, clock, secretSource, people),
      importLease: new ImportLeaseService(store.leases),
    },
    new ImportLeaverService(store, staging, clock),
  );
  const facts = new ImportFactsService(reader, staging, subscribers);
  return {
    reader: new ImportReaderService(store.leases, staging, uptimeReader, {
      ...{ clock, httpRequester, pause },
    }),
    staging,
    previews: new ImportPreviewService(facts),
    choices,
    subscribers,
    pages: new ImportPageService({
      ...{ reader, staging, pageImports, secretSource, random },
      images: new ImportImageService(parts.guardedFetch, uploads),
    }),
    components: new ImportComponentService(reader, componentParts),
    uptimes: new ImportUptimeService({ staging, dayImports: contents.componentDayImports, random }),
    downtimes: new ImportDowntimeService(eventParts),
    incidents: new ImportIncidentService(reader, eventParts),
    templates: new ImportTemplateService({
      ...{ staging, templateImports: contents.templateImports, texts, random },
    }),
  };
}
