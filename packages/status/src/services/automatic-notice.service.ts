import type { IClock } from '@stainlex/writer-kit';

import { claimingStates } from '../constants/claiming-states.constant.js';
import { draftRules } from '../constants/draft-rules.constant.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { TeamNoticeKind } from '../enums/team-notice-kind.enum.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IComponentSignal } from '../interfaces/i-component-signal.js';
import type { INoticeComponent } from '../interfaces/i-notice-component.js';
import type { IAutomaticIncidentNotice } from '../interfaces/i-team-notice.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { describeFailing } from './describe-failing.function.js';
import { parseTeamReminders } from './read-downtime-standing.function.js';
import { componentsJsonSql } from './read-incident-list.function.js';

const { resolved } = IncidentState;

/** An incident that is published by itself, as a query gives it. */
interface IAutomaticRow {
  id: string;
  name: string;
  startedAt: number;
  resolvedAt: number | null;
  remindersJson: string | null;
  componentsJson: string;
  /** When the monitor wrote its last update. */
  updatedAt: number;
  isReturned: 0 | 1;
}

/** The incidents of page `?1` that no person has touched and that are open, or were resolved since `?2`. */
const automaticSql = `SELECT id, name, startedAt, resolvedAt, teamRemindersJson AS remindersJson, ${componentsJsonSql},
    (SELECT max(createdAt) FROM incidentUpdate WHERE incidentId = incident.id) AS updatedAt,
    EXISTS (SELECT 1 FROM incidentUpdate WHERE incidentId = incident.id AND state = '${resolved}') AS isReturned
  FROM incident
  WHERE pageId = ?1 AND kind = 'incident' AND isAutomatic = 1
    AND state IN (${[...claimingStates, resolved].map((state) => `'${state}'`).join(', ')})
    AND (state <> '${resolved}' OR resolvedAt > ?2) AND id IN (SELECT incidentId FROM signal)
  ORDER BY startedAt, id`;

/** Finds what the team should hear of the incidents that are published and resolved without a person (F50, design part 2 §6.6). */
export class AutomaticNoticeService {
  /**
   * @param reader - reads the incidents.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly clock: IClock,
  ) {}

  /**
   * Lists the incidents whose last update the team does not know yet.
   *
   * @param pageId - the page.
   * @param signals - what the checks say this minute.
   * @param components - the page's components, by id.
   * @returns the notices, one at most for each incident.
   */
  async listNotices(
    pageId: string,
    signals: readonly IComponentSignal[],
    components: ReadonlyMap<string, INoticeComponent>,
  ): Promise<IAutomaticIncidentNotice[]> {
    const sinceMs = this.clock.now().getTime() - draftRules.withdrawalToldWithinMs;
    const rows = await this.reader.readAll<IAutomaticRow>({
      sql: automaticSql,
      values: [pageId, sinceMs],
    });
    return rows.flatMap((row): IAutomaticIncidentNotice[] => {
      const { id, name, startedAt, resolvedAt, remindersJson, updatedAt } = row;
      const reminders = parseTeamReminders(remindersJson);
      if (reminders.automaticToldFor === updatedAt) return [];
      const claimed = JSON.parse(row.componentsJson) as IClaimedStatus[];
      return [
        {
          ...{ kind: TeamNoticeKind.automaticIncident, incidentId: id, name, remindersJson },
          ...{ startedAt, resolvedAt, isReturned: row.isReturned === 1 },
          failing:
            resolvedAt === null ? describeFailing(claimed, components, signals, startedAt) : [],
          remindersAfter: { ...reminders, automaticToldFor: updatedAt },
        },
      ];
    });
  }
}
