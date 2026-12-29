import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { IPublishNote } from '../interfaces/i-publish-note.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { OutsideWriteService } from './outside-write.service.js';
import { createStatusId } from './status-id.function.js';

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
      sql: `SELECT serial, publishedRevision, publishedChangeMark, passStartedAt FROM publication
  WHERE pageId = ?1`,
      values: [pageId],
    });
    return (
      note ?? { serial: 0, publishedRevision: 0, publishedChangeMark: null, passStartedAt: null }
    );
  }

  /**
   * Notes that `emergency/` was read to the end and taken in, which lets the clock change the page for a while.
   *
   * @param pageId - the page.
   * @param readAtMs - when reading it began: what was written later is not in the database.
   * @param strayFileCount - how many files there are not from stainlex, for Home to say so.
   */
  async noteTakenIn(pageId: string, readAtMs: number, strayFileCount: number): Promise<void> {
    await this.outsideWrites.write([
      {
        sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, takenInAt, strayFileCount)
  VALUES (?1, ?2, 0, ?3, ?4)
  ON CONFLICT (pageId) DO UPDATE SET takenInAt = excluded.takenInAt, strayFileCount = excluded.strayFileCount`,
        values: [pageId, createStatusId(this.random), readAtMs, strayFileCount],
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
   * @param changeMark - the mark of the change that `publish.json` names, which must stay in the log.
   */
  async noteEnd(pageId: string, revision: number, changeMark: string | null): Promise<void> {
    await this.outsideWrites.write([
      {
        sql: `UPDATE publication SET publishedRevision = ?2, publishedAt = ?3, publishedChangeMark = ?4, passStartedAt = NULL
  WHERE pageId = ?1`,
        values: [pageId, revision, this.clock.now().getTime(), changeMark],
      },
    ]);
  }
}
