import type { IClock } from '@stainlex/writer-kit';

import type { IPublishPassParts } from './interfaces/i-publish-pass-parts.js';
import type { IPublishPassServices } from './interfaces/i-publish-pass-services.js';
import type { ISiteDocumentSource } from './interfaces/i-site-document-source.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import type { IStatusPageServices } from './interfaces/i-status-page-services.js';
import type { IStatusStore } from './interfaces/i-status-store.js';
import type { IStatusReader } from './ports/status-reader.port.js';
import { createEmergencyIntake } from './status-intake.module.js';
import { CarriedFileService } from './services/carried-file.service.js';
import { DatabaseStandingService } from './services/database-standing.service.js';
import { LinkedPageStateService } from './services/linked-page-state.service.js';
import { LocalTimeService } from './services/local-time.service.js';
import { OldFileService } from './services/old-file.service.js';
import { OldPageCopyService } from './services/old-page-copy.service.js';
import { OverallStatusService } from './services/overall-status.service.js';
import { PagePreviewService } from './services/page-preview.service.js';
import { PublicationNoteService } from './services/publication-note.service.js';
import { PublishContentionService } from './services/publish-contention.service.js';
import { PublishDeleteService } from './services/publish-delete.service.js';
import { PublishEditionService } from './services/publish-edition.service.js';
import { PublishManifestService } from './services/publish-manifest.service.js';
import { PublishNumberService } from './services/publish-number.service.js';
import { PublishPassService } from './services/publish-pass.service.js';
import { PublishPlanService } from './services/publish-plan.service.js';
import { PublishStartService } from './services/publish-start.service.js';
import { PublishWriteService } from './services/publish-write.service.js';
import { SiteContentService } from './services/site-content.service.js';
import { SiteFiguresService } from './services/site-figures.service.js';
import { SiteModelMapperService } from './services/site-model-mapper.service.js';
import { SiteRowsService } from './services/site-rows.service.js';
import { StorePublishService } from './services/store-publish.service.js';
import { StoreSweepService } from './services/store-sweep.service.js';
import { UptimeService } from './services/uptime.service.js';
import { UptimeDayService } from './services/uptime-day.service.js';

/**
 * Builds the publisher of one page (F50, design part 1 §5.1).
 *
 * @param pass - the database, the public store and the page.
 * @param documentSource - draws the files.
 * @param parts - the clock and the randomness.
 * @returns the publishing pass.
 */
export function createPublishPass(
  pass: IPublishPassParts,
  documentSource: ISiteDocumentSource,
  parts: IStatusModuleParts,
): PublishPassService {
  const services = createPublishPassServices(pass, documentSource, parts);
  return new PublishPassService(services, parts.clock, pass.settings);
}

/**
 * Builds the services whose steps a publishing pass puts in order.
 *
 * @param pass - the database, the public store and the page.
 * @param documentSource - draws the files.
 * @param parts - the clock and the randomness.
 * @returns the services.
 */
export function createPublishPassServices(
  pass: IPublishPassParts,
  documentSource: ISiteDocumentSource,
  { clock, random }: IStatusModuleParts,
): IPublishPassServices {
  const { carriedFiles = {}, isNoted = true, settings, store, target } = pass;
  const { isHeld = (): Promise<boolean> => Promise.resolve(false) } = pass;
  const { outsideWrites, reader } = store;
  const rows = new SiteRowsService(reader);
  const mapper = new SiteModelMapperService();
  const notes = new PublicationNoteService(reader, outsideWrites, clock, random);
  const sources = {
    contents: createSiteContentService(reader, clock),
    writes: new PublishWriteService(target),
    manifests: new PublishManifestService(target, clock),
    notes: isNoted ? notes : withoutWriting(notes),
    standings: new DatabaseStandingService(store, clock, isNoted),
    intakes: createEmergencyIntake(pass, { clock, random }),
  };
  const plans = new PublishPlanService(documentSource, settings.generator);
  const numbers = new PublishNumberService(target, clock);
  const deletes = new PublishDeleteService(target, clock, new StoreSweepService(clock));
  return {
    ...sources,
    isHeld,
    starts: new PublishStartService(sources, clock),
    mapper,
    plans,
    editions: new PublishEditionService({ ...sources, plans, deletes, numbers }),
    oldFiles: new CarriedFileService(
      new OldFileService(reader, rows, mapper, documentSource),
      carriedFiles,
    ),
    contention: new PublishContentionService(),
    deletes,
  };
}

/**
 * Builds what publishes the page for a command on the host (F50, design appendix §C).
 *
 * @param documentSource - draws the files.
 * @param parts - the clock and the randomness.
 * @returns the service.
 */
export function createStorePublish(
  documentSource: ISiteDocumentSource,
  parts: IStatusModuleParts,
): StorePublishService {
  return new StorePublishService(
    (pass) => createPublishPass(pass, documentSource, parts),
    new OldPageCopyService(),
    parts.clock,
  );
}

/**
 * Builds the preview of a page (F50, design appendix §D, screen 8).
 *
 * @param store - the open store.
 * @param pages - draws the page.
 * @param clock - the only source of now.
 * @returns the preview.
 */
export function createPagePreview(
  { reader }: IStatusStore,
  pages: IStatusPageServices,
  clock: IClock,
): PagePreviewService {
  const contents = createSiteContentService(reader, clock);
  return new PagePreviewService(contents, new SiteModelMapperService(), pages, clock);
}

/** @returns notes that are read and never written. */
function withoutWriting(notes: PublicationNoteService): IPublishPassServices['notes'] {
  return {
    readNote: (pageId) => notes.readNote(pageId),
    noteTakenIn: () => Promise.resolve(),
    noteStart: () => Promise.resolve(),
    noteEnd: () => Promise.resolve(),
  };
}

/** @returns what reads the page with its figures. */
function createSiteContentService(reader: IStatusReader, clock: IClock): SiteContentService {
  const figures = new SiteFiguresService(
    new OverallStatusService(),
    new UptimeDayService(),
    new UptimeService(),
  );
  return new SiteContentService(reader, new SiteRowsService(reader), figures, {
    localTimes: new LocalTimeService(clock),
    linkedPageStates: new LinkedPageStateService(clock),
  });
}
