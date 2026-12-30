import type { IDowntimeStanding } from '../interfaces/i-downtime-standing.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { TeamNotice } from '../interfaces/i-team-notice.js';

/**
 * Remembers on each incident what the team was told of it (F50, design part 2 §7), so that a restart and a second server
 * repeat nothing.
 *
 * @remarks
 * It writes only over what was read. Of two callers one gets the right to tell, and nothing that another part keeps in the
 * same column is lost.
 */
export class TeamReminderService {
  /** @param store - holds the column, outside the page content. */
  constructor(private readonly store: IStatusStore) {}

  /**
   * Claims telling the team of something. Whoever gets it tells the team at once.
   *
   * @param notice - what there is to tell.
   * @returns whether the caller is the one to tell it.
   */
  claim({ incidentId, remindersJson, remindersAfter }: TeamNotice): Promise<boolean> {
    return this.replace(incidentId, remindersJson, JSON.stringify(remindersAfter));
  }

  /**
   * Gives the claim back when nobody could be reached, so that the next run tries again.
   *
   * @param notice - what could not be told.
   */
  async giveBack({ incidentId, remindersJson, remindersAfter }: TeamNotice): Promise<void> {
    await this.replace(incidentId, JSON.stringify(remindersAfter), remindersJson);
  }

  /**
   * Notes that a downtime goes on after its planned end, because checks still fail. Its end then has the time at which it
   * really comes.
   *
   * @param standing - the downtime.
   * @param dueAt - the planned end.
   */
  async noteEndHeld(standing: IDowntimeStanding, dueAt: number): Promise<void> {
    const { downtime, reminders, remindersJson } = standing;
    if (reminders.endHeldFor === dueAt) return;
    const after = JSON.stringify({ ...reminders, endHeldFor: dueAt });
    await this.replace(downtime.id, remindersJson, after);
  }

  /** @returns whether the column still held what was read, and was written. */
  private async replace(
    incidentId: string,
    before: string | null,
    after: string | null,
  ): Promise<boolean> {
    const [changedRows] = await this.store.outsideWrites.write([
      {
        sql: 'UPDATE incident SET teamRemindersJson = ?3 WHERE id = ?1 AND teamRemindersJson IS ?2',
        values: [incidentId, before, after],
      },
    ]);
    return changedRows === 1;
  }
}
