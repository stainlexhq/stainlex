import { lostRecordField, restoreActions } from '../constants/restore-actions.constant.js';
import { silentTelling } from '../constants/silent-telling.constant.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IChangeDetail } from '../interfaces/i-change-detail.js';
import type { IPublishedPage, IRestoredRow } from '../interfaces/i-restored-page.js';
import type {
  IOwnChange,
  IRestoreFindings,
  IVanishedThing,
} from '../interfaces/i-restore-findings.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { readRecordId } from './publish-key.function.js';

/** What a store that holds no page lacks: nothing that anybody deleted. */
const nothingFound: IRestoreFindings = {
  ...{ incidents: [], groups: [], components: [], linkedPages: [] },
  ...{ unknownPageCount: 0, ownChanges: [], silentDowntimes: [], lostRecords: [] },
};

/** The fields of a change that somebody has written for readers. */
const writtenFields: ReadonlySet<string> = new Set(['name', 'headline', 'description', 'message']);

/**
 * Holds for a row `known` of which the page should know. When this database has the change that `publish.json` names, what was
 * changed after it is only not published yet. The revisions compared are both of this database. When it has not, `?4` is `null`,
 * and nobody can tell what was published and deleted since: so a person is asked. Never about an incident that was written
 * without the admin before the restore and taken in after it, when the pass was stopped before it could publish.
 */
const isMissingSql = `NOT EXISTS (SELECT 1 FROM change WHERE targetId = known.id AND at <= ?3
    AND json_extract(detailJson, '$.revision') > ?4)
    AND NOT EXISTS (SELECT 1 FROM change WHERE targetId = known.id AND at > ?3 AND action = 'create')`;

/**
 * Holds for an incident `known` that was changed in an old copy. The page has it only among its old pages, which the public model
 * does not hold, so it was not taken back: publishing would show the text of the copy.
 */
const isOwnSql = `EXISTS (SELECT 1 FROM change WHERE targetId = known.id AND at <= ?3
    AND json_extract(detailJson, '$.revision') > ?7)`;

const publicStatesJson = JSON.stringify(Object.values(PublicEventState));

/** What came back from the page and is not as it was. */
type TakenBackFindings = Pick<IRestoreFindings, 'silentDowntimes' | 'lostRecords'>;

/** What was written in a change. */
interface IOwnChangeRow {
  id: string;
  detailJson: string;
}

/** A public event of the database. */
interface IVanishedEventRow extends IVanishedThing {
  kind: string;
}

/**
 * Compares a restored database with the public page (F50, design part 3 §16.2): what the page no longer shows was perhaps
 * deleted since the backup, so it waits for a person.
 *
 * @remarks
 * Only what was there when the database was restored counts. What the team adds afterwards is not on the page yet, and nobody
 * has deleted it.
 */
export class RestoreFindingService {
  /** @param reader - reads the database. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * @param pageId - the page.
   * @param published - what is public; `null` for an empty store.
   * @param restored - when the database was restored, and what it had of its own.
   * @returns what an owner has to decide.
   */
  async find(
    pageId: string,
    published: IPublishedPage | null,
    restored: Pick<IRestoredRow, 'restoredAt' | 'ownAfterRevision'>,
  ): Promise<IRestoreFindings> {
    if (published === null) return nothingFound;
    const { ownAfterRevision, restoredAt } = restored;
    const { editionRevision, manifest, model } = published;
    const pageIds = Object.keys(manifest.files)
      .filter((key) => key.startsWith('incidents/'))
      .map(readRecordId);
    const toValues = (ids: ReadonlyArray<string | null>): Array<string | number | null> => [
      ...[pageId, JSON.stringify(ids), restoredAt, editionRevision],
    ];
    const [incidents, groups, components, linkedPages, unknownPages, ownChanges, takenBack] =
      await Promise.all([
        this.reader.readAll<IVanishedEventRow>({
          sql: `SELECT id, name, kind FROM incident AS known
  WHERE pageId = ?1 AND publishedAt <= ?3 AND state IN (SELECT value FROM json_each(?5))
    AND ((id NOT IN (SELECT value FROM json_each(?2)) AND ${isMissingSql})
      OR (id NOT IN (SELECT value FROM json_each(?6)) AND ${isOwnSql}))
  ORDER BY startedAt DESC, id`,
          values: [
            ...[...toValues(pageIds), publicStatesJson],
            ...[JSON.stringify(model.events.map(({ id }) => id)), ownAfterRevision],
          ],
        }),
        this.reader.readAll<IVanishedThing>({
          sql: `SELECT id, name FROM componentGroup AS known
  WHERE pageId = ?1 AND id NOT IN (SELECT value FROM json_each(?2)) AND createdAt <= ?3 AND ${isMissingSql}
    ORDER BY position, id`,
          values: toValues(model.groups.map(({ id }) => id)),
        }),
        this.reader.readAll<IVanishedThing>({
          sql: `SELECT id, name FROM component AS known
  WHERE pageId = ?1 AND id NOT IN (SELECT value FROM json_each(?2)) AND createdAt <= ?3 AND archivedAt IS NULL
    AND ${isMissingSql} ORDER BY position, id`,
          values: toValues(model.components.map(({ id }) => id)),
        }),
        this.readVanishedLinkedPages(pageId, published, restoredAt),
        this.readUnknownPages(pageIds, restored),
        this.readOwnChanges(pageId, model, restored),
        this.readTakenBack(pageId, restoredAt),
      ]);
    return {
      incidents: incidents.map(({ id, kind, name }) => {
        return { id, name, isDowntime: kind === 'maintenance' };
      }),
      groups: groups.map(({ id, name }) => ({ id, name })),
      components: components.map(({ id, name }) => ({ id, name })),
      linkedPages: linkedPages.map(({ id, name }) => ({ id, name })),
      unknownPageCount: unknownPages.length,
      ownChanges,
      ...takenBack,
    };
  }

  /**
   * Reads the pages of incidents that this database knows nothing of. What somebody has deleted here is in the change log. It was
   * deleted in an old copy when it is of the copy's own changes.
   */
  private readUnknownPages(
    pageIds: ReadonlyArray<string | null>,
    { ownAfterRevision, restoredAt }: Pick<IRestoredRow, 'restoredAt' | 'ownAfterRevision'>,
  ): Promise<object[]> {
    return this.reader.readAll<object>({
      sql: `SELECT value FROM json_each(?1) WHERE value NOT IN (SELECT id FROM incident)
    AND (value NOT IN (SELECT targetId FROM change WHERE targetId IS NOT NULL)
      OR EXISTS (SELECT 1 FROM change WHERE targetId = value AND action = 'delete' AND at <= ?2
        AND json_extract(detailJson, '$.revision') > ?3))`,
      values: [JSON.stringify(pageIds), restoredAt, ownAfterRevision],
    });
  }

  /** Reads what came back from the page and is not as it was. */
  private async readTakenBack(pageId: string, restoredAt: number): Promise<TakenBackFindings> {
    const [silentDowntimes, lostRecords] = await Promise.all([
      this.readSilentDowntimes(pageId, restoredAt),
      this.readLostRecords(pageId, restoredAt),
    ]);
    return { silentDowntimes, lostRecords };
  }

  /**
   * Reads whose messages the restore has switched off, and nobody has switched on again: downtime that the backup did not have. It
   * came from the page, which the log says with the messages, or from a file that was not on the page yet.
   */
  private async readSilentDowntimes(pageId: string, restoredAt: number): Promise<IVanishedThing[]> {
    const rows = await this.reader.readAll<IVanishedThing>({
      sql: `SELECT id, name FROM incident
  WHERE pageId = ?1 AND kind = 'maintenance' AND state IN ('scheduled', 'in_progress', 'verifying')
    AND stepsJson -> '$.telling' = ?3
    AND EXISTS (SELECT 1 FROM change WHERE targetId = incident.id AND at >= ?2 AND (
      (actorKind = '${ChangeActorKind.emergency}' AND action = 'create') OR (action = '${restoreActions.takeBack}'
        AND EXISTS (SELECT 1 FROM json_each(detailJson, '$.writtenTexts') WHERE value ->> 'name' = 'isReminding'))))
  ORDER BY scheduledFor, id`,
      values: [pageId, restoredAt, JSON.stringify(silentTelling)],
    });
    return rows.map(({ id, name }) => ({ id, name }));
  }

  /** Reads of which components the restore could not take back all that readers saw, as it has noted in the log. */
  private async readLostRecords(pageId: string, restoredAt: number): Promise<IVanishedThing[]> {
    const rows = await this.reader.readAll<IVanishedThing>({
      sql: `SELECT id, name FROM component WHERE pageId = ?1 AND archivedAt IS NULL AND id IN (
    SELECT written.value ->> 'text' FROM change, json_each(detailJson, '$.writtenTexts') AS written
    WHERE change.pageId = ?1 AND at >= ?2 AND action = ?3 AND written.value ->> 'name' = ?4)
  ORDER BY position, id`,
      values: [pageId, restoredAt, restoreActions.takeBack, lostRecordField],
    });
    return rows.map(({ id, name }) => ({ id, name }));
  }

  /**
   * Reads which lines of the list of other status pages the page no longer shows. When this database has the change that
   * `publish.json` names, it knows of every removal too, and a line that is not on the page is only not published yet. The log
   * could not tell: several lines are added in one change, which names the first.
   */
  private async readVanishedLinkedPages(
    pageId: string,
    { editionRevision, model }: IPublishedPage,
    restoredAt: number,
  ): Promise<IVanishedThing[]> {
    if (editionRevision !== null) return [];
    return this.reader.readAll<IVanishedThing>({
      sql: `SELECT id, name FROM linkedPage
  WHERE pageId = ?1 AND id NOT IN (SELECT value FROM json_each(?2)) AND createdAt <= ?3 ORDER BY position, id`,
      values: [pageId, JSON.stringify(model.linkedPages.map(({ id }) => id)), restoredAt],
    });
  }

  /** Reads what was changed here while the page went on without this database, but for texts that readers have. */
  private async readOwnChanges(
    pageId: string,
    model: ISiteModel,
    { ownAfterRevision, restoredAt }: Pick<IRestoredRow, 'restoredAt' | 'ownAfterRevision'>,
  ): Promise<readonly IOwnChange[]> {
    if (ownAfterRevision === null) return [];
    const rows = await this.reader.readAll<IOwnChangeRow>({
      sql: `SELECT id, detailJson FROM change WHERE pageId = ?1 AND at <= ?2 AND action <> ?3
    AND json_extract(detailJson, '$.revision') > ?4 ORDER BY at, rowid`,
      values: [pageId, restoredAt, restoreActions.takeBack, ownAfterRevision],
    });
    const publicText = JSON.stringify(model);
    return rows.flatMap(({ detailJson, id }) => {
      const { writtenTexts } = JSON.parse(detailJson) as IChangeDetail;
      const texts = writtenTexts
        .filter(({ name, text }) => writtenFields.has(name) && text !== '')
        .map(({ text }) => text);
      const unseen = texts.filter((text) => !publicText.includes(JSON.stringify(text)));
      return texts.length > 0 && unseen.length === 0 ? [] : [{ id, texts: unseen }];
    });
  }
}
