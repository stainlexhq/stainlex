import type { IClock } from '@stainlex/writer-kit';

import { claimingStates } from '../constants/claiming-states.constant.js';
import { draftRules } from '../constants/draft-rules.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { TeamNoticeKind } from '../enums/team-notice-kind.enum.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IComponentSignal } from '../interfaces/i-component-signal.js';
import type { IFailingComponent } from '../interfaces/i-failing-component.js';
import type {
  IChecksPassingNotice,
  IDraftWaitingNotice,
  IDraftWithdrawnNotice,
  TeamNotice,
} from '../interfaces/i-team-notice.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { IncidentCheckReadingService } from './incident-check-reading.service.js';
import { parseTeamReminders } from './read-downtime-standing.function.js';
import { componentsJsonSql } from './read-incident-list.function.js';

const minuteMs = 60_000;
const { draft, withdrawn } = IncidentState;

/** An incident, as a query gives it. */
interface INoticeRow {
  id: string;
  name: string;
  startedAt: number;
  remindersJson: string | null;
}

/** A draft that waits, as a query gives it. */
interface IWaitingRow extends INoticeRow {
  draftSince: number;
  componentsJson: string;
}

/** A draft that was withdrawn, as a query gives it. */
interface IWithdrawnRow extends INoticeRow {
  resolvedAt: number;
}

const noticeColumns = 'id, name, startedAt, teamRemindersJson AS remindersJson';

/** The monitor's drafts of page `?1` that wait, each with the time since when: that it was made, or that it came back. */
const waitingSql = `SELECT ${noticeColumns}, ${componentsJsonSql},
    (SELECT min(createdAt) FROM incidentUpdate WHERE incidentId = incident.id AND state = '${draft}'
      AND rowid > COALESCE((SELECT max(rowid) FROM incidentUpdate
        WHERE incidentId = incident.id AND state = '${withdrawn}'), 0)) AS draftSince
  FROM incident
  WHERE pageId = ?1 AND kind = 'incident' AND state = '${draft}' AND origin = 'monitor'
  ORDER BY startedAt, id`;

/** The open incidents of page `?1` that a signal belongs to. */
const foundIncidentsSql = `SELECT ${noticeColumns} FROM incident
  WHERE pageId = ?1 AND kind = 'incident' AND state IN (${claimingStates.map((state) => `'${state}'`).join(', ')})
    AND id IN (SELECT incidentId FROM signal)
  ORDER BY startedAt, id`;

/** Finds what the team should hear of drafts, and of incidents whose checks pass again (F50, design part 2 §6.5). */
export class DraftNoticeService {
  /**
   * @param reader - reads the incidents.
   * @param checks - reads what the checks say of an incident.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly checks: IncidentCheckReadingService,
    private readonly clock: IClock,
  ) {}

  /**
   * Lists what the team does not know yet, one notice at most for each incident.
   *
   * @param pageId - the page.
   * @param signals - what the checks say this minute, which names them.
   * @returns the notices.
   */
  async listNotices(pageId: string, signals: readonly IComponentSignal[]): Promise<TeamNotice[]> {
    const lists = await Promise.all([
      this.listWaiting(pageId, signals),
      this.listWithdrawn(pageId),
      this.listPassing(pageId),
    ]);
    return lists.flat();
  }

  /** Lists the drafts that wait: at once, then after 10, 30 and 60 minutes. What a silence passed over is told once. */
  private async listWaiting(
    pageId: string,
    signals: readonly IComponentSignal[],
  ): Promise<IDraftWaitingNotice[]> {
    const nowMs = this.readNow();
    const rows = await this.reader.readAll<IWaitingRow>({ sql: waitingSql, values: [pageId] });
    const names = rows.length === 0 ? new Map<string, string>() : await this.readNames(pageId);
    return rows.flatMap(({ id, draftSince, componentsJson, ...row }): IDraftWaitingNotice[] => {
      const reminders = parseTeamReminders(row.remindersJson);
      const told = reminders.draftSince === draftSince ? (reminders.draft ?? []) : [];
      const waitedMinutes = (nowMs - draftSince) / minuteMs;
      const minutes = draftRules.alertMinutes.findLast((one) => one <= waitedMinutes) ?? 0;
      if (told.some((one) => one >= minutes)) return [];
      const components = JSON.parse(componentsJson) as IClaimedStatus[];
      return [
        {
          ...{ kind: TeamNoticeKind.draftWaiting, incidentId: id, ...row },
          isRepeated: told.length > 0,
          failing: describeFailing(components, names, signals, row.startedAt),
          remindersAfter: { ...reminders, draft: [...told, minutes], draftSince },
        },
      ];
    });
  }

  private async listWithdrawn(pageId: string): Promise<IDraftWithdrawnNotice[]> {
    const rows = await this.reader.readAll<IWithdrawnRow>({
      sql: `SELECT ${noticeColumns}, resolvedAt FROM incident
  WHERE pageId = ?1 AND kind = 'incident' AND state = '${withdrawn}' AND resolvedAt > ?2
  ORDER BY startedAt, id`,
      values: [pageId, this.readNow() - draftRules.withdrawalToldWithinMs],
    });
    return rows.flatMap(({ id, resolvedAt: endedAt, ...row }): IDraftWithdrawnNotice[] => {
      const reminders = parseTeamReminders(row.remindersJson);
      if (reminders.withdrawnToldFor === endedAt) return [];
      return [
        {
          ...{ kind: TeamNoticeKind.draftWithdrawn, incidentId: id, ...row, endedAt },
          remindersAfter: { ...reminders, withdrawnToldFor: endedAt },
        },
      ];
    });
  }

  /** Lists the open incidents that the checks found and whose checks all pass again, once each. */
  private async listPassing(pageId: string): Promise<IChecksPassingNotice[]> {
    const rows = await this.reader.readAll<INoticeRow>({
      sql: foundIncidentsSql,
      values: [pageId],
    });
    const notices: IChecksPassingNotice[] = [];
    for (const { id, name, remindersJson } of rows) {
      const reminders = parseTeamReminders(remindersJson);
      if (reminders.suggestedAt !== undefined) continue;
      const { isOver, passingSince } = await this.checks.read(id);
      if (!isOver) continue;
      notices.push({
        ...{ kind: TeamNoticeKind.checksPassing, incidentId: id, name, passingSince },
        ...{ remindersJson, remindersAfter: { ...reminders, suggestedAt: this.readNow() } },
      });
    }
    return notices;
  }

  private async readNames(pageId: string): Promise<ReadonlyMap<string, string>> {
    const rows = await this.reader.readAll<Pick<INoticeRow, 'id' | 'name'>>({
      sql: 'SELECT id, name FROM component WHERE pageId = ?1',
      values: [pageId],
    });
    return new Map(rows.map(({ id, name }) => [id, name]));
  }

  private readNow(): number {
    return this.clock.now().getTime();
  }
}

/** @returns the components of a draft that do not work, with the checks that say so. */
function describeFailing(
  components: readonly IClaimedStatus[],
  names: ReadonlyMap<string, string>,
  signals: readonly IComponentSignal[],
  startedAt: number,
): IFailingComponent[] {
  return components
    .filter(({ status }) => status !== ComponentStatus.operational)
    .map(({ id }) => {
      const signal = signals.find(({ componentId }) => componentId === id);
      const checks = signal?.verdicts.filter(
        ({ isKnown, isFailingNow, isConfirmed }) => isKnown && (isFailingNow || isConfirmed),
      );
      return {
        name: names.get(id) ?? '',
        checkNames: checks?.map(({ checkName }) => checkName) ?? [],
        failingSince: signal?.failingSince ?? startedAt,
      };
    });
}
