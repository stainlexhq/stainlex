import type { IClock } from '@stainlex/writer-kit';

import { DatabaseBehindException } from '../exceptions/database-behind.exception.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { readMarkedRevision } from './read-marked-revision.function.js';

/** What the database notes of how it stands to a published page. */
interface IStandingRow {
  /** Since when it is known to be an old copy. */
  behindSince: number | null;
  /** The change that `publish.json` named when a restore took back what is public. */
  takenBackChangeMark: string | null;
}

/**
 * Keeps an old copy of the database from publishing over a newer page (F50, design part 3 §16.2).
 *
 * @remarks
 * `publish.json` names the last content change of the database it was published from, by a mark that only the server makes. An
 * old copy does not have it, however many changes are made in the copy afterwards. **So the state never ends by itself:** once
 * found, it is noted in the database and holds also when `publish.json` is damaged or gone. `status restore` ends it, which takes
 * back what is missing.
 *
 * No revision of another database is ever compared with one of this: two databases count on from the same number.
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
   * Refuses to publish a database that is older than the page, unless a restore has taken back what it lacked.
   *
   * @remarks
   * A restored database lacks the change until it has published. It may publish over the very edition whose content it took back,
   * and over no other: a copy of it that is put in place later, by hand, finds another one.
   *
   * @param pageId - the page.
   * @param manifest - what is published; `null` when nothing is, or nobody can read it.
   * @returns the revision here of the change that `publish.json` names; `null` when it is not here: nothing is published, or a
   *   restored database has not published yet.
   * @throws {DatabaseBehindException} when the page has changes that are not here.
   */
  async assertNotBehind(pageId: string, manifest: IPublishManifest | null): Promise<number | null> {
    const { behindSince, takenBackChangeMark } = await this.readNote(pageId);
    if (manifest === null) {
      if (behindSince !== null) throw new DatabaseBehindException();
      return null;
    }
    const { adminChangeMark: mark = null } = manifest;
    const revision = await readMarkedRevision(this.store.reader, pageId, mark);
    const isBehind = revision === null && mark !== takenBackChangeMark;
    if ((behindSince !== null) !== isBehind) await this.note(pageId, isBehind);
    if (isBehind) throw new DatabaseBehindException();
    return revision;
  }

  private async readNote(pageId: string): Promise<IStandingRow> {
    const [row] = await this.store.reader.readAll<IStandingRow>({
      sql: 'SELECT behindSince, takenBackChangeMark FROM publication WHERE pageId = ?1',
      values: [pageId],
    });
    return row ?? { behindSince: null, takenBackChangeMark: null };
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
