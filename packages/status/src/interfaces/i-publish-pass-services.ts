import type { OldFileService } from '../services/old-file.service.js';
import type { PublicationNoteService } from '../services/publication-note.service.js';
import type { PublishContentionService } from '../services/publish-contention.service.js';
import type { PublishDeleteService } from '../services/publish-delete.service.js';
import type { PublishManifestService } from '../services/publish-manifest.service.js';
import type { PublishNumberService } from '../services/publish-number.service.js';
import type { PublishPlanService } from '../services/publish-plan.service.js';
import type { PublishStartService } from '../services/publish-start.service.js';
import type { PublishWriteService } from '../services/publish-write.service.js';
import type { SiteContentService } from '../services/site-content.service.js';
import type { SiteModelMapperService } from '../services/site-model-mapper.service.js';

/** The services whose steps a publishing pass puts in order. */
export interface IPublishPassServices {
  /** Reads all a round decides from. */
  readonly starts: PublishStartService;
  /** Reads the page and works out its figures. */
  readonly contents: Pick<SiteContentService, 'readContent'>;
  /** Makes the public model. */
  readonly mapper: SiteModelMapperService;
  /** Draws the files and says which to write. */
  readonly plans: PublishPlanService;
  /** Writes the files and lists the store. */
  readonly writes: PublishWriteService;
  /** Reads and commits `publish.json`, and writes `live.json`. */
  readonly manifests: PublishManifestService;
  /** Notes in the database that a pass began and ended. */
  readonly notes: Pick<PublicationNoteService, 'readNote' | 'noteStart' | 'noteEnd'>;
  /** Starts again when somebody else was first. */
  readonly contention: PublishContentionService;
  /** Gives each pass a serial number of its own. */
  readonly numbers: PublishNumberService;
  /** Looks after the files of what has left the model. */
  readonly oldFiles: Pick<OldFileService, 'resolveOldFiles'>;
  /** Deletes what is not published any more. */
  readonly deletes: PublishDeleteService;
}
