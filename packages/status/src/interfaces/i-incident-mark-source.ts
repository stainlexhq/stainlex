import type { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { IClaimedStatus } from './i-claimed-status.js';

/** What decides the mark of an open incident (F50 look §7). */
export interface IIncidentMarkSource {
  /** What it says of each component. */
  components: ReadonlyArray<Pick<IClaimedStatus, 'status'>>;
  /** How bad it is. */
  impact: IncidentImpact;
}
