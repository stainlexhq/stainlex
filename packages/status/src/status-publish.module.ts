import type { IClock } from '@stainlex/writer-kit';

import type { IPublishPassParts } from './interfaces/i-publish-pass-parts.js';
import type { ISiteDocumentSource } from './interfaces/i-site-document-source.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import type { IStatusPageServices } from './interfaces/i-status-page-services.js';
import type { IStatusStore } from './interfaces/i-status-store.js';
import type { IStatusReader } from './ports/status-reader.port.js';
import { LocalTimeService } from './services/local-time.service.js';
import { OverallStatusService } from './services/overall-status.service.js';
import { PagePreviewService } from './services/page-preview.service.js';
import { PublicationNoteService } from './services/publication-note.service.js';
import { PublishManifestService } from './services/publish-manifest.service.js';
import { PublishPassService } from './services/publish-pass.service.js';
import { PublishPlanService } from './services/publish-plan.service.js';
import { PublishWriteService } from './services/publish-write.service.js';
import { SiteContentService } from './services/site-content.service.js';
import { SiteFiguresService } from './services/site-figures.service.js';
import { SiteModelMapperService } from './services/site-model-mapper.service.js';
import { SiteRowsService } from './services/site-rows.service.js';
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
  { settings, store, target }: IPublishPassParts,
  documentSource: ISiteDocumentSource,
  { clock, random }: IStatusModuleParts,
): PublishPassService {
  const { outsideWrites, reader } = store;
  return new PublishPassService(
    {
      contents: createSiteContentService(reader, clock),
      mapper: new SiteModelMapperService(),
      plans: new PublishPlanService(documentSource),
      writes: new PublishWriteService(target),
      manifests: new PublishManifestService(target, clock),
      notes: new PublicationNoteService(reader, outsideWrites, clock, random),
    },
    clock,
    settings,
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

/** @returns what reads the page with its figures. */
function createSiteContentService(reader: IStatusReader, clock: IClock): SiteContentService {
  const figures = new SiteFiguresService(
    new OverallStatusService(),
    new UptimeDayService(),
    new UptimeService(),
  );
  return new SiteContentService(
    reader,
    new SiteRowsService(reader),
    figures,
    new LocalTimeService(clock),
  );
}
