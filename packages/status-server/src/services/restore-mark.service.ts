import {
  ChangeActorKind,
  ChangeTargetKind,
  createStatusId,
  type IChange,
  type IStatusStore,
  restoreActions,
  toNoticeClosing,
} from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { IRestoreMark } from '../interfaces/i-restore-mark.js';
import { buildPageChange } from './build-page-change.function.js';

/** The mark of a restore, as `publication` has it. */
interface IRestoreMarkRow {
  restoredAt: number;
  takenInAt: number | null;
  /** How often it was restored since an owner last confirmed. */
  restoreCount: number;
}

/**
 * Marks a database as restored, and takes the mark away once an owner has looked (F50, design part 3 §16.2).
 *
 * @remarks
 * Only `status restore` sets the mark; nothing compares numbers and concludes that a database must be old.
 */
export class RestoreMarkService {
  /**
   * @param store - the store of the open status database.
   * @param clock - the only source of now.
   * @param random - for the ids.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly clock: IClock,
    private readonly random: IRandom,
  ) {}

  /**
   * Marks a restored database, before a server opens it.
   *
   * @remarks
   * Whoever was signed in signs in again, since a session in the backup may have been ended after it. What servers note about
   * themselves is forgotten: the leases, the counts of requests, the parts that did not work and a pause of the mail are of
   * another time. What waited for subscribers in the backup is ended: the lost server has probably sent it since. For the same
   * reason Home does not ask again whether to tell people of what was written without the admin before the backup.
   *
   * @param pageId - the page in it.
   */
  async markRestored(pageId: string): Promise<void> {
    const change = await buildPageChange(this.store.reader, this.random, {
      actor: { kind: ChangeActorKind.host, id: null },
      action: restoreActions.restore,
      target: { kind: ChangeTargetKind.page, id: pageId },
      writtenTexts: [],
    });
    const forgotten = [
      'session',
      'signInAttempt',
      'rateCount',
      'lease',
      'stoppedPart',
      'mailPause',
    ];
    await this.store.outsideWrites.writeLogged(change, [
      {
        sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, restoredAt, leavesMissingSince)
  VALUES (?1, ?2, 0, ?3, ?3)
  ON CONFLICT (pageId) DO UPDATE SET restoredAt = excluded.restoredAt,
    leavesMissingSince = excluded.leavesMissingSince, takenInAt = NULL,
    takenBackChangeMark = NULL, ownAfterRevision = NULL, behindSince = NULL, failingSince = NULL, lastError = NULL`,
        values: [pageId, createStatusId(this.random), this.clock.now().getTime()],
      },
      ...toNoticeClosing(this.clock.now().getTime()),
      { sql: "UPDATE emergencyEntry SET isTellingDecided = 1 WHERE state = 'takenIn'", values: [] },
      ...forgotten.map((table) => ({ sql: `DELETE FROM ${table}`, values: [] })),
    ]);
  }

  /**
   * @param pageId - the page.
   * @returns the mark, while no owner has looked since the restore; else `null`.
   */
  async readMark(pageId: string): Promise<IRestoreMark | null> {
    const [row] = await this.store.reader.readAll<IRestoreMarkRow>({
      sql: `SELECT restoredAt, takenInAt, (SELECT count(*) FROM change WHERE pageId = ?1 AND action = ?2 AND at >
    COALESCE((SELECT max(at) FROM change WHERE pageId = ?1 AND action = ?3), 0)) AS restoreCount
  FROM publication WHERE pageId = ?1 AND restoredAt IS NOT NULL`,
      values: [pageId, restoreActions.restore, restoreActions.confirm],
    });
    if (row === undefined) return null;
    const { restoreCount, restoredAt, takenInAt } = row;
    return {
      restoredAt,
      isCaughtUp: takenInAt !== null,
      isRepeated: restoreCount > 1,
    };
  }

  /**
   * Notes that an owner has looked: the clock goes on, and email once the notes about who left are read again. Before the page was
   * caught up, it changes nothing.
   *
   * @param change - the owner's change, with the id of the form.
   */
  async confirm(change: Pick<IChange, 'id' | 'pageId' | 'actor'>): Promise<void> {
    await this.store.outsideWrites.writeLogged(
      {
        ...change,
        action: restoreActions.confirm,
        target: { kind: ChangeTargetKind.page, id: change.pageId },
        writtenTexts: [],
      },
      [
        {
          sql: 'UPDATE publication SET restoredAt = NULL WHERE pageId = ?1 AND takenInAt IS NOT NULL',
          values: [change.pageId],
        },
      ],
    );
  }
}
