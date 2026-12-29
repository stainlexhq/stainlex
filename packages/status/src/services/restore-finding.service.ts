import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IPublishedPage, IRestoredRow } from '../interfaces/i-restored-page.js';
import type { IRestoreFindings, IVanishedThing } from '../interfaces/i-restore-findings.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { readRecordId } from './publish-key.function.js';

/** What a store that holds no page lacks: nothing that anybody deleted. */
const nothingFound: IRestoreFindings = { incidents: [], components: [], unknownPageCount: 0 };

/**
 * Holds for a row `known` whose last change in the backup had got to the page. While publishing failed, a change had a higher
 * revision than the published one, and then it is no riddle that the page does not show it. Nor is it for an incident that was
 * written without the admin before the restore and taken in after it, when the pass was stopped before it could publish.
 */
const wasPublishedSql = `NOT EXISTS (SELECT 1 FROM change WHERE targetId = known.id AND at <= ?3
    AND json_extract(detailJson, '$.revision') > ?4)
    AND NOT EXISTS (SELECT 1 FROM change WHERE targetId = known.id AND at > ?3 AND action = 'create')`;

const publicStatesJson = JSON.stringify(Object.values(PublicEventState));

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
   * @param restored - when the database was restored.
   * @returns what an owner has to decide.
   */
  async find(
    pageId: string,
    published: IPublishedPage | null,
    { restoredAt }: Pick<IRestoredRow, 'restoredAt'>,
  ): Promise<IRestoreFindings> {
    if (published === null) return nothingFound;
    const { manifest, model } = published;
    const pageIds = Object.keys(manifest.files)
      .filter((key) => key.startsWith('incidents/'))
      .map(readRecordId);
    const componentIds = model.components.map(({ id }) => id);
    const toValues = (ids: ReadonlyArray<string | null>): Array<string | number> => [
      ...[pageId, JSON.stringify(ids), restoredAt, manifest.adminRevision],
    ];
    const [incidents, components, unknownPages] = await Promise.all([
      this.reader.readAll<IVanishedEventRow>({
        sql: `SELECT id, name, kind FROM incident AS known
  WHERE pageId = ?1 AND id NOT IN (SELECT value FROM json_each(?2)) AND publishedAt <= ?3 AND ${wasPublishedSql}
    AND state IN (SELECT value FROM json_each(?5)) ORDER BY startedAt DESC, id`,
        values: [...toValues(pageIds), publicStatesJson],
      }),
      this.reader.readAll<IVanishedThing>({
        sql: `SELECT id, name FROM component AS known
  WHERE pageId = ?1 AND id NOT IN (SELECT value FROM json_each(?2)) AND createdAt <= ?3 AND archivedAt IS NULL
    AND ${wasPublishedSql} ORDER BY position, id`,
        values: toValues(componentIds),
      }),
      this.reader.readAll({
        // What somebody has deleted here is in the change log.
        sql: `SELECT value FROM json_each(?1) WHERE value NOT IN (SELECT id FROM incident)
    AND value NOT IN (SELECT targetId FROM change WHERE targetId IS NOT NULL)`,
        values: [JSON.stringify(pageIds)],
      }),
    ]);
    return {
      incidents: incidents.map(({ id, kind, name }) => {
        return { id, name, isDowntime: kind === 'maintenance' };
      }),
      components: components.map(({ id, name }) => ({ id, name })),
      unknownPageCount: unknownPages.length,
    };
  }
}
