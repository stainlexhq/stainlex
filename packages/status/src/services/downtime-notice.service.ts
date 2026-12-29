import type { IClock } from '@stainlex/writer-kit';

import { clockTimes } from '../constants/clock-times.constant.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { DowntimeStep } from '../enums/downtime-step.enum.js';
import { TeamNoticeKind } from '../enums/team-notice-kind.enum.js';
import type { IDowntimeWindow } from '../interfaces/i-downtime-window.js';
import type {
  IDowntimeHeldNotice,
  IDowntimeMissedNotice,
  IDowntimeSoonNotice,
  ITakenStep,
} from '../interfaces/i-team-notice.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { type DowntimeStepPlanService, isStepMissed } from './downtime-step-plan.service.js';
import {
  parseTeamReminders,
  readBegunStandings,
  readDowntimeStanding,
  toClockChangeId,
} from './read-downtime-standing.function.js';

/** A downtime that starts soon, as a query gives it. */
interface ISoonRow extends IDowntimeWindow {
  id: string;
  name: string;
  isStartAutomatic: 0 | 1;
  remindersJson: string | null;
}

/** A step the clock took, as the change log has it. */
interface ITakenStepRow {
  downtimeId: string;
  changeId: string;
  takenAt: number;
}

/** Finds what the team should hear of planned downtime, each thing once (F50, design part 2 §8.2; SP-56 to SP-58). */
export class DowntimeNoticeService {
  /**
   * @param reader - reads the downtime and the change log.
   * @param plans - decides what is due.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly plans: DowntimeStepPlanService,
    private readonly clock: IClock,
  ) {}

  /**
   * Lists the downtime that starts within three hours.
   *
   * @param pageId - the page.
   * @returns the notices. Whoever added downtime only just before it starts needs no reminder.
   */
  async listSoon(pageId: string): Promise<IDowntimeSoonNotice[]> {
    const rows = await this.reader.readAll<ISoonRow>({
      sql: `SELECT id, name, scheduledFor, scheduledUntil, teamRemindersJson AS remindersJson,
    json_extract(stepsJson, '$.start.isOn') AS isStartAutomatic
  FROM incident
  WHERE pageId = ?1 AND kind = 'maintenance' AND state = 'scheduled' AND scheduledFor > ?2
    AND scheduledFor <= ?2 + ?3 AND createdAt <= scheduledFor - ?3
  ORDER BY scheduledFor, id`,
      values: [pageId, this.clock.now().getTime(), clockTimes.tellTeamBeforeMs],
    });
    return rows.flatMap(({ id, isStartAutomatic, ...row }): IDowntimeSoonNotice[] => {
      const reminders = parseTeamReminders(row.remindersJson);
      if (reminders.startToldFor === row.scheduledFor) return [];
      return [
        {
          ...{ kind: TeamNoticeKind.downtimeSoon, incidentId: id, ...row },
          isStartAutomatic: isStartAutomatic === 1,
          remindersAfter: { ...reminders, startToldFor: row.scheduledFor },
        },
      ];
    });
  }

  /**
   * Lists the downtime that goes on after its planned end, because checks still fail.
   *
   * @param pageId - the page.
   * @returns the notices, one for each planned end.
   */
  async listHeld(pageId: string): Promise<IDowntimeHeldNotice[]> {
    const nowMs = this.clock.now().getTime();
    const standings = await readBegunStandings(this.reader, pageId, nowMs);
    return standings.flatMap((standing): IDowntimeHeldNotice[] => {
      const { downtime, failingNames, reminders, remindersJson } = standing;
      const due = this.plans.findDueStep(standing, nowMs);
      if (due?.isHeld !== true || reminders.endAskedFor === due.dueAt) return [];
      return [
        {
          ...{ kind: TeamNoticeKind.downtimeHeld, incidentId: downtime.id, name: downtime.name },
          ...{ scheduledUntil: due.dueAt, failingNames, remindersJson },
          remindersAfter: { ...reminders, endAskedFor: due.dueAt },
        },
      ];
    });
  }

  /**
   * Lists the downtime of which the clock put something on record that nobody saw: a step long after its time, or the end of
   * downtime that nobody started.
   *
   * @param pageId - the page.
   * @returns the notices, from the steps of the last day.
   */
  async listMissed(pageId: string): Promise<IDowntimeMissedNotice[]> {
    const rows = await this.reader.readAll<ITakenStepRow>({
      sql: `SELECT targetId AS downtimeId, id AS changeId, at AS takenAt FROM change
  WHERE pageId = ?1 AND at > ?2 AND actorKind = '${ChangeActorKind.clock}' ORDER BY at, id`,
      values: [pageId, this.clock.now().getTime() - clockTimes.missedToldWithinMs],
    });
    const takenTimes = new Map(rows.map(({ changeId, takenAt }) => [changeId, takenAt]));
    const ids = [...new Set(rows.map(({ downtimeId }) => downtimeId))];
    const notices = await Promise.all(ids.map((id) => this.findMissed(pageId, id, takenTimes)));
    return notices.filter((notice) => notice !== null);
  }

  /** @returns what the team does not know of one downtime yet; `null` for nothing. */
  private async findMissed(
    pageId: string,
    downtimeId: string,
    takenTimes: ReadonlyMap<string, number>,
  ): Promise<IDowntimeMissedNotice | null> {
    const standing = await readDowntimeStanding(this.reader, pageId, downtimeId);
    if (standing === null) return null;
    const { downtime, reminders, remindersJson } = standing;
    const { missedTold = [], endHeldFor } = reminders;
    const isNeverStarted = downtime.steps.start.doneAt === null;
    const steps = Object.values(DowntimeStep).flatMap((step): ITakenStep[] => {
      const takenAt = takenTimes.get(toClockChangeId(downtimeId, step));
      if (takenAt === undefined || missedTold.includes(step)) return [];
      const { dueAt } = downtime.steps[step];
      const isUnseen = isStepMissed(dueAt, takenAt) && endHeldFor !== dueAt;
      return isUnseen || isNeverStarted ? [{ step, dueAt, takenAt }] : [];
    });
    if (steps.length === 0) return null;
    const allTold = [...missedTold, ...steps.map(({ step }) => step)];
    return {
      ...{ kind: TeamNoticeKind.downtimeMissed, incidentId: downtimeId, name: downtime.name },
      ...{ steps, isNeverStarted, remindersJson },
      remindersAfter: { ...reminders, missedTold: allTold },
    };
  }
}
