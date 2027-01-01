import {
  DeliveryState,
  type IStatusStatement,
  type IStatusStore,
  newsOrderSql,
  NoticeKind,
  NoticeSubjectKind,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import {
  isFreeSql,
  isOldNewsSql,
  isPageSendingSql,
  newerNoticesSql,
  newsKindsSql,
  toConditionTimes,
} from '../constants/delivery-conditions.constant.js';
import { deliveryRules, droppedReasons } from '../constants/delivery-rules.constant.js';

const { replaced, dropped } = DeliveryState;

/** A notice that is still going out, with another update of the same incident. */
interface INoticePairRow {
  noticeId: string;
  fannedOutAt: number;
  otherId: string;
  otherFannedOutAt: number;
  /** Whether the other one is over for everybody. */
  isOtherOver: 0 | 1;
  /** Whether the other one is the newer of the two. */
  isNewer: 0 | 1;
  /** Whether messages of the notice are set aside for the other one. */
  hasSetAside: 0 | 1;
}

/** How far a notice was compared with the newer ones. */
interface IComparison {
  /** Which ones they were, and since when they are out. */
  key: string;
  /** The last person who was looked at; `null` when everybody was. */
  afterId: string | null;
}

/** The last of some people. */
interface ILastPersonRow {
  lastId: string | null;
}

/** One piece of the work. Whether there is more is read again. */
type Piece = () => Promise<void>;

/** SQL for each notice that is still going out, with every other update of the same incident that is out. */
const pairsSql = `SELECT notice.id AS noticeId, notice.fannedOutAt, other.id AS otherId, other.fannedOutAt AS otherFannedOutAt,
    other.finishedAt IS NOT NULL AS isOtherOver,
    (otherUpdate.displayAt, otherUpdate.rowid) > (${newsOrderSql.join(', ')}) AS isNewer,
    EXISTS (SELECT 1 FROM delivery WHERE delivery.noticeId = notice.id AND newerNoticeId = other.id AND ${isFreeSql}) AS hasSetAside
  FROM notice JOIN notice AS other ON other.subjectKind = notice.subjectKind AND other.subjectId = notice.subjectId
      AND other.kind = '${NoticeKind.update}' AND other.id <> notice.id AND other.fannedOutAt IS NOT NULL
    JOIN incidentUpdate AS otherUpdate ON otherUpdate.id = other.occasion
    LEFT JOIN incidentUpdate AS ownUpdate ON ownUpdate.id = notice.occasion
  WHERE notice.pageId = ?4 AND notice.finishedAt IS NULL AND notice.fannedOutAt IS NOT NULL
    AND notice.subjectKind = '${NoticeSubjectKind.incident}' AND notice.kind IN ${newsKindsSql} AND ${isPageSendingSql}
  ORDER BY notice.rowid, other.rowid`;

/**
 * Keeps out of the way what is not to be sent, a whole piece of the queue at a time (F50, design part 2 §10.2).
 *
 * @remarks
 * When a newer update goes out, the messages of the older ones to the same people are **set aside**: they name the newer notice,
 * and nobody who looks for something to send comes across them. When the newer one is over, they are replaced. When it is taken
 * back, the database itself clears the name, and they are to be sent again.
 *
 * None of this decides what is sent. Whoever claims a message looks at all of it again, so a piece that comes late, or twice
 * with two servers, does no harm.
 */
export class DeliverySweepService {
  /** How far each notice was compared. It only saves work: after a start everything is compared once more. */
  private readonly comparisons = new Map<string, IComparison>();

  /**
   * @param store - holds the queue.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly clock: IClock,
  ) {}

  /**
   * @param pageId - the page.
   * @returns whether there is anything to sweep.
   */
  async hasWork(pageId: string): Promise<boolean> {
    return (await this.findPiece(pageId)) !== null;
  }

  /**
   * Does one piece of the work, of some milliseconds. Let the server do other things before the next one.
   *
   * @param pageId - the page.
   * @returns whether there was anything to do.
   */
  async sweepPiece(pageId: string): Promise<boolean> {
    const piece = await this.findPiece(pageId);
    await piece?.();
    return piece !== null;
  }

  /**
   * Has a notice compared once more, because a message of it was found that should be set aside.
   *
   * @param noticeId - the notice.
   */
  compareAgain(noticeId: string): void {
    this.comparisons.delete(noticeId);
  }

  /** Finds what is to be done next. */
  private async findPiece(pageId: string): Promise<Piece | null> {
    const pairs = await this.store.reader.readAll<INoticePairRow>({
      sql: pairsSql,
      values: [...this.readTimes(), pageId],
    });
    this.forgetOthers(pairs);
    return (
      this.findSetAside(pairs) ?? this.findComparison(pairs) ?? (await this.findOldNews(pageId))
    );
  }

  /** What is set aside for one that is not newer any more is to be sent after all; for one that is over, it is replaced. */
  private findSetAside(pairs: readonly INoticePairRow[]): Piece | null {
    const pair = pairs.find(
      ({ hasSetAside, isNewer, isOtherOver }) =>
        hasSetAside === 1 && (isNewer === 0 || isOtherOver === 1),
    );
    if (pair === undefined) return null;
    const changeSql =
      pair.isNewer === 0 ? 'newerNoticeId = NULL' : `state = '${replaced}', leaseUntil = NULL`;
    return () =>
      this.write({
        sql: `UPDATE delivery SET ${changeSql} WHERE rowid IN (
    SELECT rowid FROM delivery WHERE noticeId = ?4 AND newerNoticeId = ?5 AND ${isFreeSql} LIMIT ?6)`,
        values: [...this.readTimes(), pair.noticeId, pair.otherId, deliveryRules.pieceSize],
      });
  }

  /** Finds a notice of which not everybody was looked at since a newer one went out. */
  private findComparison(pairs: readonly INoticePairRow[]): Piece | null {
    for (const noticeId of new Set(pairs.map((pair) => pair.noticeId))) {
      const newer = pairs.filter((pair) => pair.noticeId === noticeId && pair.isNewer === 1);
      const [first] = newer;
      if (first === undefined) continue;
      const others = newer.map(({ otherFannedOutAt, otherId }) => [otherId, otherFannedOutAt]);
      const key = JSON.stringify([first.fannedOutAt, others]);
      const known = this.comparisons.get(noticeId);
      const afterId = known?.key === key ? known.afterId : '';
      if (afterId !== null) return () => this.compare(noticeId, key, afterId);
    }
    return null;
  }

  /** Sets aside the messages of the next people who get a newer update too. */
  private async compare(noticeId: string, key: string, afterId: string): Promise<void> {
    const [last] = await this.store.reader.readAll<ILastPersonRow>({
      sql: `SELECT max(subscriberId) AS lastId FROM (SELECT subscriberId FROM delivery
    WHERE noticeId = ?1 AND subscriberId > ?2 ORDER BY subscriberId LIMIT ?3)`,
      values: [noticeId, afterId, deliveryRules.pieceSize],
    });
    const lastId = last?.lastId ?? null;
    if (lastId !== null) {
      await this.write({
        sql: `UPDATE delivery SET newerNoticeId = (SELECT newer.id ${newerNoticesSql}
      ORDER BY newerUpdate.displayAt DESC, newerUpdate.rowid DESC LIMIT 1)
  WHERE noticeId = ?1 AND subscriberId > ?2 AND subscriberId <= ?3 AND state IN ('waiting','sending')
    AND newerNoticeId IS NULL AND EXISTS (SELECT 1 ${newerNoticesSql})`,
        values: [noticeId, afterId, lastId],
      });
    }
    this.comparisons.set(noticeId, { key, afterId: lastId });
  }

  /** Finds a notice about an update from before the end of an incident that is over, which nobody is to hear of any more. */
  private async findOldNews(pageId: string): Promise<Piece | null> {
    const [old] = await this.store.reader.readAll<Pick<INoticePairRow, 'noticeId'>>({
      sql: `SELECT notice.id AS noticeId FROM notice WHERE pageId = ?4 AND finishedAt IS NULL AND fannedOutAt IS NOT NULL
    AND ${isOldNewsSql} AND ${isPageSendingSql} AND EXISTS (
      SELECT 1 FROM delivery WHERE delivery.noticeId = notice.id AND newerNoticeId IS NULL AND ${isFreeSql}) LIMIT 1`,
      values: [...this.readTimes(), pageId],
    });
    if (old === undefined) return null;
    const { outdated } = droppedReasons;
    return () =>
      this.write({
        sql: `UPDATE delivery SET state = '${dropped}', leaseUntil = NULL, reason = ?5 WHERE rowid IN (
    SELECT delivery.rowid FROM delivery JOIN notice ON notice.id = delivery.noticeId
    WHERE delivery.noticeId = ?4 AND newerNoticeId IS NULL AND ${isFreeSql} AND ${isOldNewsSql} LIMIT ?6)`,
        values: [...this.readTimes(), old.noticeId, outdated, deliveryRules.pieceSize],
      });
  }

  /** Forgets the notices that are over. */
  private forgetOthers(pairs: readonly INoticePairRow[]): void {
    const openIds = new Set(pairs.map(({ noticeId }) => noticeId));
    for (const id of this.comparisons.keys()) {
      if (!openIds.has(id)) this.comparisons.delete(id);
    }
  }

  private async write(statement: IStatusStatement): Promise<void> {
    await this.store.outsideWrites.write([statement]);
  }

  private readTimes(): [number, number, number] {
    return toConditionTimes(this.clock.now().getTime());
  }
}
