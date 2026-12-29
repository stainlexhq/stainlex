import type { IPublishPassParts } from './interfaces/i-publish-pass-parts.js';
import type { ISiteDocumentSource } from './interfaces/i-site-document-source.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import { LocalTimeService } from './services/local-time.service.js';
import { OverallStatusService } from './services/overall-status.service.js';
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
  const figures = new SiteFiguresService(
    new OverallStatusService(),
    new UptimeDayService(),
    new UptimeService(),
  );
  const rows = new SiteRowsService(reader);
  return new PublishPassService(
    {
      contents: new SiteContentService(reader, rows, figures, new LocalTimeService(clock)),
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
