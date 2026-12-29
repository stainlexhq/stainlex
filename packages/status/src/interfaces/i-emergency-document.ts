import type { EmergencyFile } from './i-emergency-file.js';

/** One stored file of `emergency/` (F50, design part 1 §5.4). */
export interface IEmergencyDocument {
  /** The id in its name. */
  id: string;
  /** What it says; `null` when it is damaged, or of a version this stainlex does not know. */
  file: EmergencyFile | null;
  /** Its text as it is stored. */
  text: string;
}
