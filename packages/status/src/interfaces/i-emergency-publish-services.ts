import type { EmergencyFileService } from '../services/emergency-file.service.js';
import type { EmergencyMergeService } from '../services/emergency-merge.service.js';
import type { EmergencyStartService } from '../services/emergency-start.service.js';
import type { PublishContentionService } from '../services/publish-contention.service.js';
import type { PublishDeleteService } from '../services/publish-delete.service.js';
import type { PublishEditionService } from '../services/publish-edition.service.js';
import type { PublishPlanService } from '../services/publish-plan.service.js';
import type { PublishWriteService } from '../services/publish-write.service.js';

/** The services whose steps writing without the admin puts in order (F50, design part 1 §5.4). */
export interface IEmergencyPublishServices {
  /** Reads the page and the files. */
  readonly starts: EmergencyStartService;
  /** Makes and writes a file. */
  readonly files: EmergencyFileService;
  /** Adds the files to the page. */
  readonly merges: EmergencyMergeService;
  /** Draws the files readers get. */
  readonly plans: PublishPlanService;
  /** Takes the steps every writer takes. */
  readonly editions: PublishEditionService;
  /** Deletes what the admin meant to delete and did not get to. */
  readonly deletes: Pick<PublishDeleteService, 'deleteWithdrawn'>;
  /** Lists the changes made without the admin. */
  readonly writes: PublishWriteService;
  /** Starts again when somebody else was first. */
  readonly contention: PublishContentionService;
}
