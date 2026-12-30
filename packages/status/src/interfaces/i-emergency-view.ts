import type { EmergencyFile } from './i-emergency-file.js';
import type { ISiteModel } from './i-site-model.js';

/** What the writer of a change has seen of the page (F50, design part 1 §5.4). */
export interface IEmergencyView {
  /** The published model. */
  model: ISiteModel;
  /** The files in `emergency/` that can be read. */
  files: readonly EmergencyFile[];
}
