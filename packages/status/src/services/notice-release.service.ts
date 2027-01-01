import type { IClock } from '@stainlex/writer-kit';

import { newsOrderSql } from '../constants/news-order.constant.js';
import { noticeTimes } from '../constants/notice-times.constant.js';
import type { INotice } from '../interfaces/i-notice.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { ICatchUpGate } from '../ports/catch-up-gate.port.js';
import type { NoticeAudienceService } from './notice-audience.service.js';

/** A notice whose deliveries are still to be made. */
interface IWaitingNoticeRow extends Pick<INotice, 'id' | 'subjectKind' | 'createdAt'> {
  readonly isByPerson: 0 | 1;
  /** Whether readers can see what it is about. */
  readonly isOnPage: 0 | 1;
}

/**
 * Lets notices go to people when their time has come (F50, design part 2 §10.2).
 *
 * @remarks
 * - **The page goes first,** but for two minutes at most.
 * - **What the clock or the monitor started, and what was written before this server started,** waits until everything written
 *   without the admin is taken in (design part 1 §5.4).
 * - **Nothing goes** while nobody has looked at a restored page, or while the page is known to hold changes that are not in this
 *   database: then another server may have told people.
 *
 * It may run twice at once, and may be stopped anywhere: each notice is one batch.
 */
export class NoticeReleaseService {
  private readonly startedAtMs: number;

  /**
   * @param store - holds the notices.
   * @param audiences - says who is told.
   * @param gate - says whether everything written without the admin is taken in.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly audiences: NoticeAudienceService,
    private readonly gate: ICatchUpGate,
    private readonly clock: IClock,
  ) {
    this.startedAtMs = clock.now().getTime();
  }

  /**
   * Makes the deliveries of every notice that need not wait any more, the newest one first: it takes the place of the earlier
   * ones about the same incident.
   *
   * @param pageId - the page.
   */
  async releaseDue(pageId: string): Promise<void> {
    const waiting = await this.readWaiting(pageId);
    if (waiting.length === 0) return;
    const isCaughtUp = await this.gate.isCaughtUp(pageId);
    const nowMs = this.clock.now().getTime();
    for (const notice of waiting) {
      if (!this.isReleased(notice, isCaughtUp, nowMs)) continue;
      await this.store.outsideWrites.write(this.audiences.toFanOut(notice, nowMs));
    }
  }

  private isReleased(
    { isByPerson, isOnPage, createdAt }: IWaitingNoticeRow,
    isCaughtUp: boolean,
    nowMs: number,
  ): boolean {
    const isFromNow = isByPerson === 1 && createdAt >= this.startedAtMs;
    if (!isFromNow && !isCaughtUp) return false;
    return isOnPage === 1 || nowMs - createdAt >= noticeTimes.pageFirstMs;
  }

  /** Reads what waits, the newest news first. */
  private readWaiting(pageId: string): Promise<IWaitingNoticeRow[]> {
    return this.store.reader.readAll<IWaitingNoticeRow>({
      sql: `SELECT notice.id, subjectKind, notice.createdAt, isByPerson,
    COALESCE(publishedRevision, 0) >= COALESCE(json_extract(detailJson, '$.revision'), 0) AS isOnPage
  FROM notice LEFT JOIN publication ON publication.pageId = notice.pageId
    LEFT JOIN incidentUpdate AS ownUpdate ON ownUpdate.id = notice.occasion
  WHERE notice.pageId = ?1 AND finishedAt IS NULL AND fannedOutAt IS NULL AND restoredAt IS NULL AND behindSince IS NULL
  ORDER BY ${newsOrderSql.map((place) => `${place} DESC`).join(', ')}, notice.rowid DESC`,
      values: [pageId],
    });
  }
}
