import {
  type ILinkedPageRead,
  type IStatusStatement,
  linkedPageLimits,
  LinkedPageStateService,
} from '@stainlex/status';

import type { ITriedPage } from '../interfaces/i-linked-page-turn.js';

/** What a try leaves of the last good read. */
type LastGoodRead = Pick<ILinkedPageRead, 'state' | 'stateSince' | 'readAt'>;

/**
 * @returns the last good read as it is after a try that failed. One from later than now was written under a wrong clock, and is
 *   forgotten: the page would seem well once more when that time comes.
 */
function keepLastGoodRead({ read, triedAtMs }: ITriedPage): LastGoodRead {
  const { state = null, stateSince = null, readAt = null } = read ?? {};
  const latestMs = triedAtMs + linkedPageLimits.clockAheadToleranceMs;
  return { state, stateSince, readAt: readAt !== null && readAt > latestMs ? null : readAt };
}

/** @returns the last good read as it is after the try. A state that is new, or was unknown meanwhile, begins now. */
function toLastGoodRead(tried: ITriedPage): LastGoodRead {
  const { answer, read, triedAtMs } = tried;
  const { state } = answer;
  if (state === null) return keepLastGoodRead(tried);
  const states = new LinkedPageStateService({ now: (): Date => new Date(triedAtMs) });
  const shown = states.resolve(true, read);
  const sinceMs = shown.state === state ? shown.sinceMs : null;
  return { state, stateSince: sinceMs ?? triedAtMs, readAt: triedAtMs };
}

/**
 * Builds the statement that keeps what a try to read a listed status page gave (F50, hub design H3.1).
 *
 * @remarks
 * It writes nothing when the line was removed, got another address or became a link only since it was read from the list, nor
 * when another try was kept meanwhile. After a good read the team is told anew of the next silence.
 *
 * @param tried - the line, what was known of it, and what came.
 * @returns the statement, for `outsideWrites`.
 */
export function toLinkedPageReadWrite(tried: ITriedPage): IStatusStatement {
  const { answer, line, read, triedAtMs } = tried;
  const { state, stateSince, readAt } = toLastGoodRead(tried);
  const { entityTag, isLiveFileThere, problem, retryAtMs } = answer;
  return {
    sql: `INSERT INTO linkedPageRead
    (linkedPageId, state, stateSince, readAt, triedAt, retryAt, problem, isLiveFileThere, entityTag)
  SELECT id, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 FROM linkedPage WHERE id = ?1 AND url = ?2 AND isRead = 1
  ON CONFLICT (linkedPageId) DO UPDATE SET
    state = excluded.state, stateSince = excluded.stateSince, readAt = excluded.readAt, triedAt = excluded.triedAt,
    retryAt = excluded.retryAt, problem = excluded.problem, isLiveFileThere = excluded.isLiveFileThere,
    entityTag = excluded.entityTag, isTold = CASE WHEN excluded.problem IS NULL THEN 0 ELSE isTold END
  WHERE linkedPageRead.triedAt = ?11`,
    values: [
      ...[line.id, line.url, state, stateSince, readAt, triedAtMs, retryAtMs, problem],
      isLiveFileThere === null ? null : Number(isLiveFileThere),
      ...[entityTag, read?.triedAt ?? null],
    ],
  };
}
