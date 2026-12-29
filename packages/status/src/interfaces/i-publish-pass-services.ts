import type { PublicationNoteService } from '../services/publication-note.service.js';
import type { PublishManifestService } from '../services/publish-manifest.service.js';
import type { PublishPlanService } from '../services/publish-plan.service.js';
import type { PublishWriteService } from '../services/publish-write.service.js';
import type { SiteContentService } from '../services/site-content.service.js';
import type { SiteModelMapperService } from '../services/site-model-mapper.service.js';

/** The services whose steps a publishing pass puts in order. */
export interface IPublishPassServices {
  /** Reads the page and works out its figures. */
  readonly contents: SiteContentService;
  /** Makes the public model. */
  readonly mapper: SiteModelMapperService;
  /** Draws the files and says which to write. */
  readonly plans: PublishPlanService;
  /** Writes the files and lists the store. */
  readonly writes: PublishWriteService;
  /** Reads and commits `publish.json`, and writes `live.json`. */
  readonly manifests: PublishManifestService;
  /** Notes in the database that a pass began and ended. */
  readonly notes: PublicationNoteService;
}
