import type { IOldFiles } from './i-old-files.js';
import type { IPlannedFile } from './i-planned-file.js';

/** Every file of the page for one model (F50, design part 1 §5.1). */
export interface IPublishPlan {
  /** The hash that names the model's `site/<hash>.json`. */
  site: string;
  /** The files that were drawn, that one among them. */
  files: IPlannedFile[];
  /** The old files that stay as they are. */
  keptFiles: IOldFiles['keptFiles'];
}
