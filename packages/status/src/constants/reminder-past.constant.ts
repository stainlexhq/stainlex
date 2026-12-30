import { IncidentState } from '../enums/incident-state.enum.js';
import { clockTimes } from './clock-times.constant.js';

/**
 * SQL for whether the row `notice` of the outer statement reminds of a start that is not to come any more (F50, design part 2
 * §8.2): the downtime has begun, was cancelled or deleted, or was moved, which gives it another reminder.
 *
 * @param nowSql - the placeholder of the time.
 * @returns the condition. It only means something for a notice of the kind `reminder`, whose occasion is its own due time.
 */
export function toReminderPastSql(nowSql: string): string {
  return `NOT EXISTS (SELECT 1 FROM incident WHERE incident.id = notice.subjectId AND incident.state = '${IncidentState.scheduled}'
      AND incident.scheduledFor > ${nowSql}
      AND incident.scheduledFor - ${String(clockTimes.remindBeforeMs)} = CAST(notice.occasion AS INTEGER))`;
}
