import type { IRandom } from '@stainlex/writer-kit';

import {
  claimedByHand,
  componentStatusesFromWorst,
} from '../constants/component-statuses.constant.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { IRecordStart } from '../interfaces/i-record-start.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { createStatusId } from './status-id.function.js';

/** A status set by hand from an earlier moment on. */
interface IHandStatusPlan {
  /** The statements that put it on record. */
  statements: readonly IStatusStatement[];
  /** Whether it is the last one set by hand. */
  isLastWord: boolean;
}

/** The components and moments of a JSON list `?1` of `IRecordStart`. */
const partSql = `part (componentId, startMs) AS (
  SELECT json_extract(value, '$.componentId'), json_extract(value, '$.startMs') FROM json_each(?1)
)`;

/** The worst status of which more claims have started than ended so far. */
const worstHeldSql = componentStatusesFromWorst
  .map(
    (status) =>
      `WHEN SUM(SUM(change) FILTER (WHERE status = '${status}')) OVER untilNow > 0 THEN '${status}'`,
  )
  .join(' ');

/**
 * What each component of the list showed from its moment on, worked out from the claims: at each moment a claim starts or
 * ends, the worst of those that hold. Where none does, there is no span: nobody knows what the component showed.
 *
 * It counts the claims of each status as they start and end, in one run through the times. Asking at each moment which
 * claims hold would take the square of their number.
 */
const rebuiltSpansSql = `WITH ${partSql}, event (componentId, at, status, change) AS (
  SELECT part.componentId, MAX(startedAt, startMs), status, 1 FROM part JOIN componentClaim USING (componentId)
  WHERE endedAt IS NULL OR endedAt > startMs
  UNION ALL
  SELECT part.componentId, endedAt, status, -1 FROM part JOIN componentClaim USING (componentId) WHERE endedAt > startMs
), shown (componentId, at, status) AS (
  SELECT componentId, at, CASE ${worstHeldSql} END FROM event GROUP BY componentId, at
  WINDOW untilNow AS (PARTITION BY componentId ORDER BY at)
), step (componentId, at, status, earlierStatus) AS (
  SELECT componentId, at, status, LAG(status) OVER (PARTITION BY componentId ORDER BY at) FROM shown
), rebuilt (componentId, status, startedAt, endedAt) AS (
  SELECT componentId, status, at, LEAD(at) OVER (PARTITION BY componentId ORDER BY at)
  FROM step WHERE status IS NOT earlierStatus
)
INSERT INTO componentStatusSpan (id, componentId, status, startedAt, endedAt)
SELECT ?2 || '-' || componentId || '-' || startedAt, componentId, status, startedAt, endedAt
FROM rebuilt WHERE status IS NOT NULL`;

/**
 * Changes what an incident claimed in the past, and with it what its components showed (F50, design part 2 §7 and §8.4).
 *
 * @remarks
 * A past incident, a draft that is published with the time of its first failure, and a start or end that is corrected all
 * count in uptime, as in Statuspage, whose uptime follows the components' states (raw 15 §2.3). The spans of the
 * components are therefore worked out again from the claims, from the first moment that changes. They cannot be patched:
 * a span holds only the worst status, and not what was claimed under it.
 *
 * A claim from before a component's record gives spans for its own time only. Between them and the record there is a gap,
 * without information, which uptime draws grey.
 */
export class ComponentHistoryService {
  /** @param random - for the spans' ids. */
  constructor(private readonly random: IRandom) {}

  /**
   * Makes the statements that replace all an incident ever claimed; they come before those of `ComponentStatusService`.
   *
   * @param reader - the content write's reader.
   * @param incidentId - the incident.
   * @param componentIds - every component the incident was ever about.
   * @param claims - what it claimed and claims, each component's in the order of time.
   * @returns the statements; none when the claims are as they were.
   */
  async planClaims(
    reader: IStatusReader,
    incidentId: string,
    componentIds: readonly string[],
    claims: readonly IComponentClaim[],
  ): Promise<IStatusStatement[]> {
    const presentClaims = await reader.readAll<IComponentClaim>({
      sql: `SELECT componentId, status, startedAt, endedAt FROM componentClaim
  WHERE claimedBy = ?1 AND componentId IN (SELECT value FROM json_each(?2)) ORDER BY componentId, startedAt, rowid`,
      values: [incidentId, JSON.stringify(componentIds)],
    });
    const changes = componentIds.flatMap((componentId) =>
      findChange(componentId, presentClaims, claims),
    );
    if (changes.length === 0) return [];
    const changedIds = new Set(changes.map(({ componentId }) => componentId));
    const newClaims = claims.filter(({ componentId }) => changedIds.has(componentId));
    return [
      {
        sql: `DELETE FROM componentClaim WHERE claimedBy = ?1 AND componentId IN (SELECT value FROM json_each(?2))`,
        values: [incidentId, JSON.stringify([...changedIds])],
      },
      {
        sql: `INSERT INTO componentClaim (componentId, claimedBy, status, startedAt, endedAt)
SELECT json_extract(value, '$.componentId'), ?1, json_extract(value, '$.status'), json_extract(value, '$.startedAt'),
  json_extract(value, '$.endedAt') FROM json_each(?2)`,
        values: [incidentId, JSON.stringify(newClaims)],
      },
      ...(await this.planSpans(reader, changes)),
    ];
  }

  /**
   * Makes the statements that set a component's status by hand from an earlier moment on, up to when somebody set it next.
   * They come before those of `ComponentStatusService`.
   *
   * @param reader - the content write's reader.
   * @param change - the component, the status and the moment.
   * @param isImported - whether an import says so, and nobody here.
   * @returns the statements, and whether nobody has set it since, so that the status is the component's own now.
   */
  async planHandStatus(
    reader: IStatusReader,
    { componentId, startedAt: atMs, status }: Omit<IComponentClaim, 'endedAt'>,
    isImported = false,
  ): Promise<IHandStatusPlan> {
    const ofHand = `componentId = ?1 AND claimedBy = '${claimedByHand}'`;
    const claims = await reader.readAll<Pick<IComponentClaim, 'startedAt'>>({
      sql: `SELECT startedAt FROM componentClaim WHERE ${ofHand} ORDER BY startedAt`,
      values: [componentId],
    });
    // Before its record begins there is nothing to change.
    const startMs = Math.max(atMs, claims[0]?.startedAt ?? atMs);
    const nextMs = claims.find(({ startedAt }) => startedAt > startMs)?.startedAt ?? null;
    return {
      isLastWord: nextMs === null,
      statements: [
        {
          sql: `DELETE FROM componentClaim WHERE ${ofHand} AND startedAt = ?2`,
          values: [componentId, startMs],
        },
        {
          sql: `UPDATE componentClaim SET endedAt = ?2
  WHERE ${ofHand} AND startedAt < ?2 AND (endedAt IS NULL OR endedAt > ?2)`,
          values: [componentId, startMs],
        },
        {
          sql: `INSERT INTO componentClaim (componentId, claimedBy, status, startedAt, endedAt, isImported)
  VALUES (?1, '${claimedByHand}', ?2, ?3, ?4, ?5)`,
          values: [componentId, status, startMs, nextMs, Number(isImported)],
        },
        ...(await this.planSpans(reader, [{ componentId, startMs }])),
      ],
    };
  }

  /**
   * Makes the statements that work the spans out again from the claims, after those that changed the claims.
   *
   * @param reader - the content write's reader.
   * @param changes - the components, each with the first moment at which its claims changed.
   * @returns the statements.
   */
  async planSpans(
    reader: IStatusReader,
    changes: readonly IRecordStart[],
  ): Promise<IStatusStatement[]> {
    const startsJson = JSON.stringify(await readRecordStarts(reader, changes));
    return [
      {
        sql: `WITH ${partSql}
DELETE FROM componentStatusSpan WHERE rowid IN (
  SELECT earlierSpan.rowid FROM part JOIN componentStatusSpan AS earlierSpan
  ON earlierSpan.componentId = part.componentId AND earlierSpan.startedAt >= startMs)`,
        values: [startsJson],
      },
      { sql: rebuiltSpansSql, values: [startsJson, createStatusId(this.random)] },
    ];
  }
}

/** @returns the first moment at which the claims for a component may differ; nothing when they are the same. */
function findChange(
  componentId: string,
  presentClaims: readonly IComponentClaim[],
  newClaims: readonly IComponentClaim[],
): IRecordStart[] {
  const [present, next] = [presentClaims, newClaims].map((claims) =>
    claims
      .filter((claim) => claim.componentId === componentId)
      .map(({ status, startedAt, endedAt }) => ({ status, startedAt, endedAt })),
  );
  if (present === undefined || next === undefined) return [];
  if (JSON.stringify(present) === JSON.stringify(next)) return [];
  const startMs = Math.min(...[...present, ...next].map(({ startedAt }) => startedAt));
  return [{ componentId, startMs }];
}

/**
 * @returns the changes, each moved back to the start of the last span before it. That span is then made again too, so it
 *   goes on as one when the change takes away what ended it, and no span starts where no claim does.
 */
function readRecordStarts(
  reader: IStatusReader,
  changes: readonly IRecordStart[],
): Promise<IRecordStart[]> {
  return reader.readAll<IRecordStart>({
    sql: `WITH ${partSql}
SELECT componentId, COALESCE((
  SELECT MAX(startedAt) FROM componentStatusSpan
  WHERE componentStatusSpan.componentId = part.componentId AND startedAt < startMs), startMs) AS startMs FROM part`,
    values: [JSON.stringify(changes)],
  });
}
