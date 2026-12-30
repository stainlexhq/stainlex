import { IncidentState } from '../enums/incident-state.enum.js';
import { finalDowntimeStates } from './downtime-moves.constant.js';

const finalStatesSql = [IncidentState.resolved, ...finalDowntimeStates]
  .map((state) => `'${state}'`)
  .join(', ');

/**
 * SQL for whether the row `notice` of the outer statement is about an update from before the end of an incident or a downtime
 * that is over (F50, design part 2 §10.3). It is no news any more.
 */
export const isFromBeforeEndSql = `EXISTS (SELECT 1 FROM incidentUpdate JOIN incident ON incident.id = incidentUpdate.incidentId
      WHERE incidentUpdate.id = notice.occasion AND incident.state IN (${finalStatesSql})
        AND incidentUpdate.state NOT IN (${finalStatesSql}))`;
