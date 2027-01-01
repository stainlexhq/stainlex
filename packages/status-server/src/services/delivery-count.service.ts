import {
  DeliveryState,
  type IStatusReader,
  type NoticeCounts,
  type NoticeKind,
  NoticeSubjectKind,
} from '@stainlex/status';

import { formatCount } from '../browser/format-count.js';
import { tellWords } from '../browser/tell-words.js';
import type { IToldNotice } from '../interfaces/i-told-notice.js';

const { counts: words } = tellWords;

/** The states of a message, in the order in which they are said. */
const shownStates = [
  ...[DeliveryState.sent, DeliveryState.waiting, DeliveryState.refused, DeliveryState.replaced],
  ...[DeliveryState.dropped, DeliveryState.expired, DeliveryState.uncertain],
] as const;

/** A notice as the query gives it. */
interface IToldNoticeRow {
  occasion: string;
  kind: NoticeKind;
  createdAt: number;
  fannedOutAt: number | null;
  finishedAt: number | null;
  isOvertaken: 0 | 1;
  countsJson: string | null;
  liveCountsJson: string;
}

/**
 * SQL for how many messages of the notice of the outer statement are in which state now. Whoever gets a newer update in its place
 * is not waiting for this one.
 */
const liveCountsSql = `(SELECT json_group_object(state, rowCount) FROM (
    SELECT CASE WHEN state = '${DeliveryState.sending}' THEN '${DeliveryState.waiting}'
        WHEN state = '${DeliveryState.waiting}' AND newerNoticeId IS NOT NULL THEN '${DeliveryState.replaced}'
        ELSE state END AS state, COUNT(*) AS rowCount
      FROM delivery WHERE noticeId = notice.id GROUP BY 1 ORDER BY 1))`;

/** Tells what became of telling people of an incident or a downtime (F50, SP-39): counts for each update, and nobody's address. */
export class DeliveryCountService {
  /** @param reader - reads the database. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Reads all that people were told, or are to be told, of an incident or a downtime.
   *
   * @param incidentId - the incident or the downtime.
   * @returns one for each update and each reminder, the oldest first. The counts of one that is over stay after its messages
   *   are deleted.
   */
  async listTold(incidentId: string): Promise<IToldNotice[]> {
    const rows = await this.reader.readAll<IToldNoticeRow>({
      sql: `SELECT occasion, kind, createdAt, fannedOutAt, finishedAt, countsJson, ${liveCountsSql} AS liveCountsJson,
    json_extract(detailJson, '$.isOvertaken') IS NOT NULL AS isOvertaken
  FROM notice WHERE subjectKind = '${NoticeSubjectKind.incident}' AND subjectId = ?1 ORDER BY createdAt, rowid`,
      values: [incidentId],
    });
    return rows.map((row) => ({
      ...{ occasion: row.occasion, kind: row.kind, createdAt: row.createdAt },
      isFinished: row.finishedAt !== null,
      isReleased: row.fannedOutAt !== null,
      isOvertaken: row.isOvertaken === 1,
      counts: JSON.parse(
        row.finishedAt === null ? row.liveCountsJson : (row.countsJson ?? row.liveCountsJson),
      ) as NoticeCounts,
    }));
  }
}

/**
 * Says what became of telling people of one update.
 *
 * @param told - what is known of it; `undefined` when nobody was to be told.
 * @returns the text, such as `1,180 sent, 20 waiting, 4 refused by their email provider.`
 */
export function describeCounts(told: IToldNotice | undefined): string {
  if (told === undefined) return words.nobody;
  const said = shownStates.flatMap((state) => {
    const count = told.counts[state] ?? 0;
    return count === 0 ? [] : [words[state](formatCount(count))];
  });
  if (said.length > 0) return `${said.join(', ')}.`;
  if (told.isOvertaken) return words.overtaken;
  return told.isReleased ? words.noFollowers : words.soon;
}
