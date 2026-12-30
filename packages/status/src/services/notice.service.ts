import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import type { IIncidentUpdateEdit } from '../interfaces/i-incident-update-edit.js';
import type { INoticeCause, INoticeSpread } from '../interfaces/i-notice-cause.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import { keptCountsSql } from '../constants/kept-counts.constant.js';
import { toNoticeReopening } from './notice-reopening.function.js';

/**
 * The makers whose changes people are told of, and whether each is a person. Nobody is told by itself of what comes from
 * `emergency/`, from an import or from a restore: that happened long ago, or somebody else has told them.
 */
const isPersonByMaker: ReadonlyMap<ChangeActorKind, boolean> = new Map([
  [ChangeActorKind.member, true],
  [ChangeActorKind.token, true],
  [ChangeActorKind.clock, false],
  [ChangeActorKind.monitor, false],
]);

/** SQL for the page's revision with this change, and for the components that the incident now has. */
const [revisionSql, componentIdsSql] = [
  '(SELECT revision FROM page WHERE id = incident.pageId)',
  'SELECT componentId AS id FROM incidentComponent WHERE incidentId = incident.id',
];

/** SQL for the components of a notice that waits still, when more join: those that left with its update stay. */
const widenedComponentIdsSql = `json((SELECT json_group_array(id) FROM (
      SELECT value AS id FROM json_each(notice.detailJson, '$.componentIds')
      UNION SELECT value FROM json_each(excluded.detailJson, '$.componentIds'))))`;

/** SQL for the components of which people have had the notice already, when more join: all it was ever for. */
const toldComponentIdsSql = `json((SELECT json_group_array(id) FROM (
      SELECT value AS id FROM json_each(notice.detailJson, '$.componentIds')
      UNION SELECT value FROM json_each(notice.detailJson, '$.toldComponentIds')
      UNION SELECT value FROM json_each(excluded.detailJson, '$.toldComponentIds'))))`;

/**
 * Writes down what people are to be told, for the batch of the change that causes it (F50, design part 2 §10.2 and §10.3). So a
 * crash loses neither, and never leaves the one without the other.
 *
 * @remarks
 * A notice about an update has the update's id. So there is at most one, however often a change is tried or corrected. It holds
 * no text: what is sent is read from the update when it is sent, so a correction made before that is in it.
 */
export class NoticeService {
  /**
   * Plans the notice about an update.
   *
   * @remarks
   * Whether there is anything to tell is read from the rows as the batch has just written them. There is nothing when the update
   * is not public, when its maker wants nobody told, when people were told of it already, and when the incident was over before
   * it was on the page.
   *
   * @param cause - the update, and who made it when.
   * @returns the statements, to come after those that write the update; none for a maker of whose changes nobody is told.
   */
  planUpdateNotice({
    maker,
    updateId,
    atMs,
    formerComponentIds = [],
  }: INoticeCause): IStatusStatement[] {
    const isByPerson = isPersonByMaker.get(maker);
    if (isByPerson === undefined) return [];
    return [
      {
        sql: `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt)
  SELECT incidentUpdate.id, incident.pageId, 'incident', incident.id, 'update', incidentUpdate.id, ?2,
    json_object('revision', ${revisionSql}, 'componentIds', json((SELECT json_group_array(id) FROM (
      ${componentIdsSql} UNION SELECT value FROM json_each(?4))))), ?3
  FROM incidentUpdate JOIN incident ON incident.id = incidentUpdate.incidentId
  WHERE incidentUpdate.id = ?1 AND isPublic = 1 AND isTellingWanted = 1 AND isTold = 0 AND isBackfilled = 0
  ON CONFLICT DO NOTHING`,
        values: [updateId, Number(isByPerson), atMs, JSON.stringify(formerComponentIds)],
      },
    ];
  }

  /**
   * Plans that whoever chose a component that joins a downtime is told of its newest update, when the change says nothing itself
   * (design part 2 §10.3).
   *
   * @remarks
   * An update has one notice, so that one goes out once more, and only to people whom it was not for before. That is told by the
   * components and not by the deliveries, which are deleted after 30 days. While the notice waits still, it is for more people.
   *
   * @param spread - the downtime, and what it had before.
   * @returns the statements, to come after those that write the downtime.
   */
  planSpreadNotice({
    maker,
    incidentId,
    atMs,
    formerComponentIds,
  }: INoticeSpread): IStatusStatement[] {
    const isByPerson = isPersonByMaker.get(maker);
    if (isByPerson === undefined) return [];
    return [
      {
        sql: `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt)
  SELECT newest.id, incident.pageId, 'incident', incident.id, 'update', newest.id, ?2,
    json_object('revision', ${revisionSql}, 'componentIds', json((SELECT json_group_array(id) FROM (${componentIdsSql}))),
      'toldComponentIds', json(?4)), ?3
  FROM incident JOIN incidentUpdate AS newest ON newest.id = (SELECT id FROM incidentUpdate WHERE incidentId = incident.id
    AND isPublic = 1 AND (isTellingWanted = 1 OR EXISTS (SELECT 1 FROM notice WHERE notice.id = incidentUpdate.id))
    ORDER BY displayAt DESC, incidentUpdate.rowid DESC LIMIT 1)
  WHERE incident.id = ?1
  ON CONFLICT (id) DO UPDATE SET ${keptCountsSql},
    detailJson = CASE WHEN notice.fannedOutAt IS NULL
      THEN json_set(notice.detailJson, '$.revision', excluded.detailJson -> '$.revision',
        '$.componentIds', ${widenedComponentIdsSql})
      ELSE json_set(excluded.detailJson, '$.toldComponentIds', ${toldComponentIdsSql}) END,
    isByPerson = CASE WHEN notice.fannedOutAt IS NULL THEN notice.isByPerson ELSE excluded.isByPerson END,
    createdAt = CASE WHEN notice.fannedOutAt IS NULL THEN notice.createdAt ELSE excluded.createdAt END,
    fannedOutAt = NULL, finishedAt = NULL`,
        values: [incidentId, Number(isByPerson), atMs, JSON.stringify(formerComponentIds)],
      },
    ];
  }

  /**
   * Plans what a corrected update does to its notice: only a change of mind about telling people does anything.
   *
   * @remarks
   * The notice goes only while nobody was told. Once somebody was, the others hear the same. An earlier one that it had taken the
   * place of is news again.
   *
   * @param cause - the update, and who corrects it when.
   * @param edit - the correction.
   * @param replaced - the old values of what it sets.
   * @returns the statements, to come after those that write the update.
   */
  planEditedNotice(
    cause: INoticeCause,
    { isTellingWanted: isWanted }: Partial<IIncidentUpdateEdit>,
    { isTellingWanted: wasWanted }: Partial<IIncidentUpdateEdit>,
  ): IStatusStatement[] {
    if (isWanted === wasWanted) return [];
    if (isWanted === true) return this.planUpdateNotice(cause);
    return [
      {
        sql: `DELETE FROM notice WHERE id = ?1 AND kind = 'update' AND countsJson IS NULL
  AND NOT EXISTS (SELECT 1 FROM delivery WHERE noticeId = notice.id AND state IN ('sending', 'sent', 'uncertain', 'replaced'))`,
        values: [cause.updateId],
      },
      toNoticeReopening(cause.updateId),
    ];
  }
}
