import type { IClock } from '@stainlex/writer-kit';

import { restoreActions } from '../constants/restore-actions.constant.js';
import { DatabaseBehindException } from '../exceptions/database-behind.exception.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';

/** How a database stands to a published page. */
interface IStandingRow {
  revision: number;
  /** Since when it is known to be an old copy. */
  behindSince: number | null;
  /** Whether `status restore` put it there, and it has not published since. */
  isRestored: 0 | 1;
  /** Whether its change log has the change that `publish.json` names. */
  isKnown: 0 | 1;
}

/**
 * Keeps an old copy of the database from publishing over a newer page (F50, design part 3 §16.2).
 *
 * @remarks
 * `publish.json` names the last content change of the database it was published from. An old copy does not have it, however many
 * changes are made in the copy afterwards. **So the state never ends by itself:** once found, it is noted in the database and
 * holds also when `publish.json` is damaged or gone. `status restore` ends it, which takes back what is missing.
 */
export class DatabaseStandingService {
  /**
   * @param store - the database.
   * @param clock - the only source of now.
   * @param isNoted - whether to keep in the database what was found; not for a dry run, which writes nothing.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly clock: IClock,
    private readonly isNoted: boolean,
  ) {}

  /**
   * Refuses to publish a database that is older than the page, unless `status restore` put it there.
   *
   * @remarks
   * A restored database lacks the change until it has published, also when an owner has looked before that and taken the mark
   * away. So a restore counts that is in the change log and later than all this database has published.
   *
   * @param pageId - the page.
   * @param manifest - what is published; `null` when nothing is, or nobody can read it.
   * @returns whether `publish.json` speaks of this database; not after a restore, until it has published.
   * @throws {DatabaseBehindException} when the page has changes that are not here.
   */
  async assertNotBehind(pageId: string, manifest: IPublishManifest | null): Promise<boolean> {
    const row = await this.readStanding(pageId, manifest);
    if (row === undefined) return false;
    const isOwn = manifest !== null && isOfDatabase(manifest, row);
    if (row.isRestored === 1) return isOwn;
    const isBehind = manifest === null ? row.behindSince !== null : !isOwn;
    if ((row.behindSince !== null) !== isBehind) await this.note(pageId, isBehind);
    if (isBehind) throw new DatabaseBehindException();
    return isOwn;
  }

  private async readStanding(
    pageId: string,
    manifest: IPublishManifest | null,
  ): Promise<IStandingRow | undefined> {
    const [row] = await this.store.reader.readAll<IStandingRow>({
      sql: `SELECT revision, behindSince, restoredAt IS NOT NULL OR EXISTS (SELECT 1 FROM change
    WHERE change.pageId = page.id AND action = ?2 AND at > COALESCE(publishedAt, 0)) AS isRestored,
    EXISTS (SELECT 1 FROM change WHERE change.pageId = page.id AND change.id = ?3) AS isKnown
  FROM page LEFT JOIN publication ON publication.pageId = page.id WHERE page.id = ?1`,
      values: [pageId, restoreActions.restore, manifest?.adminChangeId ?? null],
    });
    return row;
  }

  /** Keeps what was found, for the screens to say so. */
  private async note(pageId: string, isBehind: boolean): Promise<void> {
    if (!this.isNoted) return;
    await this.store.outsideWrites.write([
      {
        sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, behindSince) VALUES (?1, '', 0, ?2)
  ON CONFLICT (pageId) DO UPDATE SET behindSince = excluded.behindSince`,
        values: [pageId, isBehind ? this.clock.now().getTime() : null],
      },
    ]);
  }
}

/** @returns whether a page was published from this database, or from what it was before. */
function isOfDatabase(
  { adminChangeId, adminRevision }: IPublishManifest,
  { isKnown, revision }: IStandingRow,
): boolean {
  // A page whose log had no change yet names none.
  return (adminChangeId ?? null) === null ? adminRevision <= revision : isKnown === 1;
}
