import type { IClock } from '@stainlex/writer-kit';

import { claimingStates } from '../constants/claiming-states.constant.js';
import { clockTimes } from '../constants/clock-times.constant.js';
import { TeamNoticeKind } from '../enums/team-notice-kind.enum.js';
import type { IOpenIncidentNotice } from '../interfaces/i-team-notice.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { parseTeamReminders } from './read-downtime-standing.function.js';

const hourMs = 3_600_000;

/** An open incident, as a query gives it. */
interface IOpenIncidentRow {
  id: string;
  name: string;
  openSince: number;
  lastUpdateAt: number;
  remindersJson: string | null;
}

const openStatesSql = claimingStates.map((state) => `'${state}'`).join(', ');

/**
 * The open incidents of page `?1`, each with the first update since it was opened for the last time. That counts by when it
 * was written: an incident that began long ago and was reported just now is no news to the team.
 */
const openIncidentsSql = `SELECT id, name, teamRemindersJson AS remindersJson,
    (SELECT min(createdAt) FROM incidentUpdate WHERE incidentId = incident.id AND isPublic = 1 AND state IN (${openStatesSql})
      AND displayAt >= COALESCE((SELECT max(displayAt) FROM incidentUpdate
        WHERE incidentId = incident.id AND state = 'resolved'), 0)) AS openSince,
    (SELECT max(displayAt) FROM incidentUpdate WHERE incidentId = incident.id AND isPublic = 1) AS lastUpdateAt
  FROM incident WHERE pageId = ?1 AND kind = 'incident' AND state IN (${openStatesSql}) ORDER BY startedAt, id`;

/**
 * Finds the incidents that are open for so long that the team should be reminded: after 3, 6, 12 and 24 hours, then daily
 * (F50, design part 2 §7; SP-48).
 */
export class IncidentReminderService {
  /**
   * @param reader - reads the incidents.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly clock: IClock,
  ) {}

  /**
   * Lists the reminders that are due. After a silence there is one for each incident, and not one for each hour that passed.
   *
   * @param pageId - the page.
   * @returns the notices.
   */
  async listNotices(pageId: string): Promise<IOpenIncidentNotice[]> {
    const nowMs = this.clock.now().getTime();
    const rows = await this.reader.readAll<IOpenIncidentRow>({
      sql: openIncidentsSql,
      values: [pageId],
    });
    return rows.flatMap(({ id, openSince, ...row }): IOpenIncidentNotice[] => {
      const reminders = parseTeamReminders(row.remindersJson);
      const told = reminders.openSince === openSince ? (reminders.open ?? []) : [];
      const openForMs = nowMs - openSince;
      const hours = findReachedHours(openForMs);
      if (hours <= Math.max(0, ...told)) return [];
      return [
        {
          ...{ kind: TeamNoticeKind.incidentOpen, incidentId: id, ...row, openForMs },
          remindersAfter: { ...reminders, open: [...told, hours], openSince },
        },
      ];
    });
  }
}

/** @returns the last hour with a reminder that has passed; 0 before the first. */
function findReachedHours(openForMs: number): number {
  const dayHours = Math.max(...clockTimes.reminderHours);
  const days = Math.floor(openForMs / (dayHours * hourMs));
  if (days > 0) return days * dayHours;
  return clockTimes.reminderHours.findLast((hours) => hours * hourMs <= openForMs) ?? 0;
}
