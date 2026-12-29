import type { IPublishPassParts } from './interfaces/i-publish-pass-parts.js';
import type { IPublishPassServices } from './interfaces/i-publish-pass-services.js';
import type { ISiteDocumentSource } from './interfaces/i-site-document-source.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import { LocalTimeService } from './services/local-time.service.js';
import { OldFileService } from './services/old-file.service.js';
import { OverallStatusService } from './services/overall-status.service.js';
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
  { settings, store, target }: IPublishPassParts,
  documentSource: ISiteDocumentSource,
  { clock, random }: IStatusModuleParts,
): IPublishPassServices {
  const { outsideWrites, reader } = store;
  const figures = new SiteFiguresService(
    new OverallStatusService(),
    new UptimeDayService(),
    new UptimeService(),
  );
  const rows = new SiteRowsService(reader);
  const mapper = new SiteModelMapperService();
  const sources = {
    contents: new SiteContentService(reader, rows, figures, new LocalTimeService(clock)),
    writes: new PublishWriteService(target),
    manifests: new PublishManifestService(target, clock),
    notes: new PublicationNoteService(reader, outsideWrites, clock, random),
  };
  const plans = new PublishPlanService(documentSource, settings.generator);
  const numbers = new PublishNumberService(target, clock);
  const deletes = new PublishDeleteService(target, clock, new StoreSweepService(clock));
  return {
    ...sources,
    starts: new PublishStartService(sources, clock),
    mapper,
    plans,
    editions: new PublishEditionService({ ...sources, plans, deletes, numbers }),
    oldFiles: new OldFileService(reader, rows, mapper, documentSource),
    contention: new PublishContentionService(),
    deletes,
  };
}
