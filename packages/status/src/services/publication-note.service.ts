import type { IClock, IRandom } from '@stainlex/writer-kit';

import { restoreActions } from '../constants/restore-actions.constant.js';
import { DatabaseBehindException } from '../exceptions/database-behind.exception.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishNote } from '../interfaces/i-publish-note.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { OutsideWriteService } from './outside-write.service.js';
import { createStatusId } from './status-id.function.js';

/** How far the database is, and whether it was restored. */
interface IPageStandingRow {
  revision: number;
  isRestored: 0 | 1;
}

/**
 * Notes in the database that a publishing pass began and ended (F50, design part 1 §5.1, appendix §A, table
 * `publication`).
 *
 * @remarks
 * The note is what a pass that was stopped leaves behind. Without it the next one would trust `publish.json`, which does
 * not know of the files that were already written.
 */
export class PublicationNoteService {
  /**
   * @param reader - reads the note.
   * @param outsideWrites - writes it: publishing changes nothing on the page.
   * @param clock - the only source of now.
   * @param random - for the publisher's id, which names this database and stays the same.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly outsideWrites: OutsideWriteService,
    private readonly clock: IClock,
    private readonly random: IRandom,
  ) {}

  /**
   * @param pageId - the page.
   * @returns what was noted; for a page that was never published, that nothing was.
   */
  async readNote(pageId: string): Promise<IPublishNote> {
    const [note] = await this.reader.readAll<IPublishNote>({
      sql: 'SELECT serial, publishedRevision, passStartedAt FROM publication WHERE pageId = ?1',
      values: [pageId],
    });
    return note ?? { serial: 0, publishedRevision: 0, passStartedAt: null };
  }

  /**
   * Refuses to publish a database that is older than the page (F50, design part 3 §16.2), unless `status restore` put it there.
   *
   * @remarks
   * A restored database keeps the lower revision until it has published, also when an owner has looked before that and taken
   * the mark away. So a restore counts that is in the change log and later than all this database has published.
   *
   * @param pageId - the page.
   * @param manifest - what is published; `null` when nothing is.
   * @throws {DatabaseBehindException} when an admin has published a later revision than the database has.
   */
  async assertNotBehind(pageId: string, manifest: IPublishManifest | null): Promise<void> {
    if (manifest === null) return;
    const [row] = await this.reader.readAll<IPageStandingRow>({
      sql: `SELECT revision, restoredAt IS NOT NULL OR EXISTS (SELECT 1 FROM change
    WHERE change.pageId = page.id AND action = ?2 AND at > COALESCE(publishedAt, 0)) AS isRestored
  FROM page LEFT JOIN publication ON publication.pageId = page.id WHERE page.id = ?1`,
      values: [pageId, restoreActions.restore],
    });
    const { adminRevision } = manifest;
    if (row?.isRestored === 0 && row.revision < adminRevision) {
      throw new DatabaseBehindException(row.revision, adminRevision);
    }
  }

  /**
   * Notes that `emergency/` was read to the end and taken in, which lets the clock change the page for a while.
   *
   * @param pageId - the page.
   * @param readAtMs - when reading it began: what was written later is not in the database.
   */
  async noteTakenIn(pageId: string, readAtMs: number): Promise<void> {
    await this.outsideWrites.write([
      {
        sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, takenInAt) VALUES (?1, ?2, 0, ?3)
  ON CONFLICT (pageId) DO UPDATE SET takenInAt = excluded.takenInAt`,
        values: [pageId, createStatusId(this.random), readAtMs],
      },
    ]);
  }

  /**
   * Notes that a pass begins, before it writes the first file.
   *
   * @param pageId - the page.
   * @param serial - its number, which from now on belongs to it alone.
   */
  async noteStart(pageId: string, serial: number): Promise<void> {
    await this.outsideWrites.write([
      {
        sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, serial, passStartedAt)
  VALUES (?1, ?2, 0, ?3, ?4)
  ON CONFLICT (pageId) DO UPDATE SET serial = excluded.serial, passStartedAt = excluded.passStartedAt`,
        values: [pageId, createStatusId(this.random), serial, this.clock.now().getTime()],
      },
    ]);
  }

  /**
   * Notes that a revision is public: a pass's files are all in the store and committed, or nothing a reader sees has changed.
   *
   * @param pageId - the page.
   * @param revision - the page's revision that is now public.
   */
  async noteEnd(pageId: string, revision: number): Promise<void> {
    await this.outsideWrites.write([
      {
        sql: 'UPDATE publication SET publishedRevision = ?2, publishedAt = ?3, passStartedAt = NULL WHERE pageId = ?1',
        values: [pageId, revision, this.clock.now().getTime()],
      },
    ]);
  }
}
