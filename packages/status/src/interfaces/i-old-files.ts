import type { IPlannedFile } from './i-planned-file.js';
import type { IPublishManifest } from './i-publish-manifest.js';

/** The files of incidents and months that have left the public model (F50, design part 1 §5.1, "Old pages"). */
export interface IOldFiles {
  /** Those that were drawn again. */
  files: IPlannedFile[];
  /** Those that stay as they are, with their entries in `publish.json`. */
  keptFiles: IPublishManifest['files'];
  /** Whether they are other files than the published ones: one is new, changed or gone. */
  isChanged: boolean;
  /** Whether a text was taken back since the published edition, so that no older model may stay for its day. */
  isTextWithdrawn: boolean;
}
