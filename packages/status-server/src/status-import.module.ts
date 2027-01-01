import type { IStatusStore } from '@stainlex/status';

import type { ISourceApiClientParts } from './interfaces/i-source-api-client-parts.js';
import type { IStatusImport, IStatusImportParts } from './interfaces/i-status-import.js';
import type { IImportSourceReader } from './ports/import-source-reader.port.js';
import { HtmlToMarkdownService } from './services/html-to-markdown.service.js';
import { ImageUploadService } from './services/image-upload.service.js';
import { ImportChangeService } from './services/import-change.service.js';
import { ImportChoiceService } from './services/import-choice.service.js';
import { ImportComponentService } from './services/import-component.service.js';
import { ImportDowntimeService } from './services/import-downtime.service.js';
import { ImportFactsService } from './services/import-facts.service.js';
import { ImportImageService } from './services/import-image.service.js';
import { ImportIncidentService } from './services/import-incident.service.js';
import { ImportConsentService } from './services/import-consent.service.js';
import { ImportLeaseService } from './services/import-lease.service.js';
import { ImportLeftFactsService } from './services/import-left-facts.service.js';
import { ImportLeftoverService } from './services/import-leftover.service.js';
import { ImportLeaverService } from './services/import-leaver.service.js';
import { ImportMissingService } from './services/import-missing.service.js';
import { ImportPageService } from './services/import-page.service.js';
import { ImportPreviewService } from './services/import-preview.service.js';
import { ImportReaderService } from './services/import-reader.service.js';
import { ImportReadingService } from './services/import-reading.service.js';
import { ImportStagingService } from './services/import-staging.service.js';
import { ImportStandingService } from './services/import-standing.service.js';
import { ImportTemplateService } from './services/import-template.service.js';
import { ImportUptimeService } from './services/import-uptime.service.js';
import { ImportSubscriberService } from './services/import-subscriber.service.js';
import { ImportUptimeReaderService } from './services/import-uptime-reader.service.js';
import { ImportWriteService } from './services/import-write.service.js';
import { InstatusAccountService } from './services/instatus-account.service.js';
import { InstatusSourceReader } from './services/instatus-source-reader.service.js';
import { InstatusMaintenanceService } from './services/instatus-maintenance.service.js';
import { InstatusIdentityService } from './services/instatus-identity.service.js';
import { InstatusPeopleReader } from './services/instatus-people-reader.service.js';
import { InstatusPostmortemService } from './services/instatus-postmortem.service.js';
import { InstatusPublicComponentService } from './services/instatus-public-component.service.js';
import { InstatusPublicPageService } from './services/instatus-public-page.service.js';
import { OutageUptimeService } from './services/outage-uptime.service.js';
import { pause } from './services/pause.function.js';
import { PublicProofService } from './services/public-proof.service.js';
import { StatuspageAccountService } from './services/statuspage-account.service.js';
import { StatuspageSourceReader } from './services/statuspage-source-reader.service.js';
import { SubscriberArrivalService } from './services/subscriber-arrival.service.js';
import { SubscriberMergeService } from './services/subscriber-merge.service.js';
import { TeamImageService } from './services/team-image.service.js';

/** The services that write what was read, each its own kind. */
type ImportWriters = Pick<
  IStatusImport,
  'components' | 'downtimes' | 'incidents' | 'pages' | 'subscribers' | 'templates' | 'uptimes'
>;

/** @returns what brings the subscribers over. */
function createSubscriberImport(
  store: IStatusStore,
  { clock, contents, random, secretSource }: IStatusImportParts,
  staging: ImportStagingService,
  choices: ImportChoiceService,
): ImportSubscriberService {
  const people = new SubscriberMergeService(store.reader, contents.importMerges, clock);
  return new ImportSubscriberService(
    {
      ...{ store, staging, choices, clock, random, consents: new ImportConsentService() },
      arrivals: new SubscriberArrivalService(store, clock, secretSource, people),
      importLease: new ImportLeaseService(store.leases),
    },
    new ImportLeaverService(store, staging, clock),
    new ImportMissingService(store, staging, clock),
    new InstatusIdentityService(store.reader),
  );
}

/** @returns what writes each kind of thing. */
function createWriters(
  { reader }: IStatusStore,
  parts: IStatusImportParts,
  staging: ImportStagingService,
  subscribers: ImportSubscriberService,
): ImportWriters {
  const { contents, random, secretSource } = parts;
  const teamImages = new TeamImageService(parts.publishTarget);
  const uploads = new ImageUploadService(teamImages, parts.reportFailure);
  const { componentImports, eventImports, pageImports } = contents;
  const texts = new HtmlToMarkdownService();
  const eventParts = { staging, eventImports, texts, random };
  return {
    subscribers,
    pages: new ImportPageService({
      ...{ reader, staging, pageImports, secretSource, random },
      images: new ImportImageService(parts.guardedFetch, uploads),
    }),
    components: new ImportComponentService(reader, { staging, componentImports, random }),
    uptimes: new ImportUptimeService({ staging, dayImports: contents.componentDayImports, random }),
    downtimes: new ImportDowntimeService(eventParts),
    incidents: new ImportIncidentService(reader, eventParts),
    templates: new ImportTemplateService({
      ...{ staging, templateImports: contents.templateImports, texts, random },
    }),
  };
}

/**
 * Builds what reads each service that a page can be imported from (F50, task 1908).
 *
 * @param store - knows the time zone of the page here, and whom an earlier import brought.
 * @param staging - keeps what was read.
 * @param clientParts - what calls the services, and the public pages of their accounts.
 * @returns one reader for each.
 */
export function createImportSources(
  store: Pick<IStatusStore, 'outsideWrites' | 'reader'>,
  staging: ImportStagingService,
  clientParts: Pick<ISourceApiClientParts, 'clock' | 'httpRequester' | 'pause'> &
    Pick<IStatusImportParts, 'guardedFetch'>,
): readonly IImportSourceReader[] {
  const { clock, guardedFetch } = clientParts;
  const publicPages = new InstatusPublicPageService(guardedFetch, staging);
  const proofs = new PublicProofService(staging);
  return [
    new StatuspageSourceReader(
      new StatuspageAccountService(clientParts),
      staging,
      new ImportUptimeReaderService(staging, clock),
    ),
    new InstatusSourceReader(
      new InstatusAccountService(clientParts),
      staging,
      {
        leftFacts: new ImportLeftFactsService(store.reader),
        postmortems: new InstatusPostmortemService(publicPages, proofs),
        maintenances: new InstatusMaintenanceService(publicPages, proofs),
        publicComponents: new InstatusPublicComponentService(publicPages, staging, store.reader),
        uptimes: new OutageUptimeService(store.reader, staging, clock),
        people: new InstatusPeopleReader(
          staging,
          new ImportMissingService(store, staging, clock),
          clock,
        ),
      },
      clock,
    ),
  ];
}

/**
 * Builds the import of a page from another service (F50, design part 3 §13).
 *
 * @param store - the status page's database.
 * @param parts - the calls, the public store, what writes the page, the clock and the randomness.
 * @returns what reads an account, what keeps it until the import ends, what says beforehand what the import will do, and what
 *   writes it.
 */
export function createStatusImport(store: IStatusStore, parts: IStatusImportParts): IStatusImport {
  const { clock, httpRequester, random } = parts;
  const { leases, reader } = store;
  const staging = new ImportStagingService(store, clock, random);
  const choices = new ImportChoiceService(staging);
  const subscribers = createSubscriberImport(store, parts, staging, choices);
  const writers = createWriters(store, parts, staging, subscribers);
  const previews = new ImportPreviewService(new ImportFactsService(reader, staging, subscribers));
  const changes = new ImportChangeService(reader);
  const clientParts = { clock, httpRequester, pause };
  const sources = createImportSources(store, staging, {
    ...{ ...clientParts, guardedFetch: parts.guardedFetch },
  });
  const pageReader = new ImportReaderService(leases, staging, sources, clientParts);
  return {
    ...{ reader: pageReader, staging, previews, choices, ...writers },
    readings: new ImportReadingService(sources, pageReader, staging, reader),
    standings: new ImportStandingService(reader, clock),
    writer: new ImportWriteService({
      ...{ store, clock, staging, choices, previews, writers },
      changes,
      leftovers: new ImportLeftoverService(reader, changes),
    }),
  };
}
