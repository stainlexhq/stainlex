import type { EmergencyChange } from './i-emergency-file.js';

/** What a person asks for without the admin (F50, design part 1 §5.4). */
export interface IEmergencyRequest {
  /** The change. */
  change: EmergencyChange;
  /** The incident or downtime it is about; `null` for a component, and for an action that opens something. */
  incidentId: string | null;
}
