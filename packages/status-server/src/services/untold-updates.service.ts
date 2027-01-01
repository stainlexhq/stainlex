import {
  EventKind,
  type IContentRequest,
  type IStatusContentServices,
  type IStatusStore,
  isFromBeforeEndSql,
} from '@stainlex/status';

import type { IUntoldUpdate, IUntoldUpdates } from '../interfaces/i-untold-updates.js';
import type { TellChoiceService } from './tell-choice.service.js';

/** For how long Home asks. A question about something of last week helps nobody. */
const askedForMs = 7 * 86_400_000;

/** An update as the query gives it. */
interface IUntoldUpdateRow extends Omit<IUntoldUpdate, 'isNews'> {
  isPast: 0 | 1;
}

/** A component that one of the updates is about. */
interface IComponentIdRow {
  componentId: string;
}

/**
 * Picks the update of each incident and downtime that speaks for it.
 *
 * @param updates - updates, the newest first.
 * @returns the newest of each, in the same order.
 */
export function listNewest(updates: readonly IUntoldUpdate[]): IUntoldUpdate[] {
  const seenEventIds = new Set<string>();
  return updates.filter(({ eventId }) => {
    const isNewest = !seenEventIds.has(eventId);
    seenEventIds.add(eventId);
    return isNewest;
  });
}

/**
 * Finds the updates that were published without the admin, and has people told of them once a person says so (F50, design part 1
 * §5.4).
 *
 * @remarks
 * Nobody is told of them by itself, since hours may have passed. Of each incident only the newest one goes out: its email has the
 * earlier ones below it.
 */
export class UntoldUpdatesService {
  /**
   * @param store - holds the updates, and what was decided.
   * @param content - has people told.
   * @param tells - counts them.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly content: Pick<IStatusContentServices, 'downtimes' | 'incidents'>,
    private readonly tells: Pick<TellChoiceService, 'findOffer'>,
  ) {}

  /**
   * Finds the updates that nobody has decided about.
   *
   * @param pageId - the page.
   * @param nowMs - now.
   * @returns them; `null` when there are none, or nobody can be told of anything.
   */
  async findUntold(pageId: string, nowMs: number): Promise<IUntoldUpdates | null> {
    const updates = await this.listUpdates(pageId, nowMs);
    if (updates.length === 0) return null;
    const eventIds = updates.filter(({ isNews }) => isNews).map(({ eventId }) => eventId);
    const rows = await this.store.reader.readAll<IComponentIdRow>({
      sql: `SELECT DISTINCT componentId FROM incidentComponent
  WHERE incidentId IN (SELECT value FROM json_each(?1)) ORDER BY componentId`,
      values: [JSON.stringify(eventIds)],
    });
    const offer = await this.tells.findOffer(
      pageId,
      rows.map(({ componentId }) => componentId),
    );
    if (typeof offer?.count !== 'number') return null;
    return { updates, peopleCount: eventIds.length === 0 ? 0 : offer.count };
  }

  /**
   * Has people told of the updates that a person has seen on Home.
   *
   * @param request - who says so.
   * @param nowMs - now.
   * @param seenIds - the updates that were on the screen. One that came since is asked about anew.
   * @returns of how many of them people are told; 0 when somebody else decided against it first, or they are no news any more.
   */
  async tell(request: IContentRequest, nowMs: number, seenIds: readonly string[]): Promise<number> {
    const { change } = request;
    const updates = await this.listUpdates(change.pageId, nowMs);
    const seen = updates.filter(({ id, isNews }) => isNews && seenIds.includes(id));
    for (const { eventId, eventKind, id } of listNewest(seen)) {
      const { downtimes, incidents } = this.content;
      const service = eventKind === EventKind.maintenance ? downtimes : incidents;
      // Each is a change of its own. What was on the screen besides does not matter for it.
      const own = { change: { ...change, id: `${change.id}-${id}` }, seenRevision: null };
      await service.editUpdate(own, eventId, id, { isTellingWanted: true });
    }
    await this.leave(seenIds);
    const told = await this.store.reader.readAll<object>({
      sql: "SELECT 1 FROM notice WHERE kind = 'update' AND id IN (SELECT value FROM json_each(?1))",
      values: [JSON.stringify(seenIds)],
    });
    return told.length;
  }

  /**
   * Notes that somebody has decided about updates, so that Home asks no more.
   *
   * @param seenIds - the updates that were on the screen.
   */
  async leave(seenIds: readonly string[]): Promise<void> {
    await this.store.outsideWrites.write([
      {
        sql: 'UPDATE emergencyEntry SET isTellingDecided = 1 WHERE id IN (SELECT value FROM json_each(?1))',
        values: [JSON.stringify(seenIds)],
      },
    ]);
  }

  /** @returns the updates that nobody has decided about, the newest first. */
  private async listUpdates(pageId: string, nowMs: number): Promise<IUntoldUpdate[]> {
    const rows = await this.store.reader.readAll<IUntoldUpdateRow>({
      sql: `SELECT own.id, incident.id AS eventId, incident.name AS eventName, incident.kind AS eventKind, own.displayAt,
    (EXISTS (SELECT 1 FROM notice AS newer JOIN incidentUpdate AS newerUpdate ON newerUpdate.id = newer.occasion
        WHERE newer.subjectKind = 'incident' AND newer.subjectId = incident.id AND newer.kind = 'update'
          AND newer.fannedOutAt IS NOT NULL
          AND (newerUpdate.displayAt, newerUpdate.rowid) > (own.displayAt, own.rowid))
      OR EXISTS (SELECT 1 FROM (SELECT own.id AS occasion) AS notice WHERE ${isFromBeforeEndSql})) AS isPast
  FROM emergencyEntry JOIN incidentUpdate AS own ON own.id = emergencyEntry.id
    JOIN incident ON incident.id = own.incidentId
  WHERE incident.pageId = ?1 AND emergencyEntry.isTellingDecided = 0 AND own.isPublic = 1 AND own.isTellingWanted = 0
    AND incident.isBackfilled = 0 AND own.displayAt > ?2
  ORDER BY own.displayAt DESC, own.rowid DESC`,
      values: [pageId, nowMs - askedForMs],
    });
    return rows.map(({ isPast, ...row }) => ({ ...row, isNews: isPast === 0 }));
  }
}
