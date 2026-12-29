import type { IDowntimeFields } from './i-downtime-fields.js';
import type { IIncidentMove } from './i-incident-move.js';

/** One row of the table of moves of planned downtime (F50, appendix 2 §I). A switch it names must stand as it says. */
export interface IDowntimeMove
  extends
    Pick<IIncidentMove, 'from' | 'to' | 'makers'>,
    Partial<Pick<IDowntimeFields, 'isStartAutomatic' | 'isEndAutomatic'>> {}
