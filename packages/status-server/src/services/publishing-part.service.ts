import {
  createStatusId,
  type IStatusStore,
  LeaseName,
  type PublishPassService,
  StatusConfigPart,
} from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { ITickPart } from '../interfaces/i-tick-part.js';
import type { IUnpublishedRevisionRow } from '../interfaces/i-unpublished-revision-row.js';
import { readPage } from './read-page.function.js';

/** Publishes the page: once a minute, and at once after a change (F50, design part 1 §5.1). */
export class PublishingPartService implements ITickPart {
  readonly leaseName = LeaseName.publish;

  readonly configPart = StatusConfigPart.publishing;

  private pass: Pick<PublishPassService, 'publish'> | null = null;

  /**
   * @param store - the store of the open database.
   * @param createPass - makes the publisher of a page, once its id is known.
   * @param clock - the only source of now.
   * @param random - for the publisher's id, when a page fails before its first pass began.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly createPass: (pageId: string) => Pick<PublishPassService, 'publish'>,
    private readonly clock: IClock,
    private readonly random: IRandom,
  ) {}

  /** Runs one pass, and notes that publishing works. Before the set-up there is no page, and nothing to do. */
  async run(): Promise<void> {
    const page = await readPage(this.store.reader);
    if (page === null) return;
    this.pass ??= this.createPass(page.id);
    await this.pass.publish();
    await this.store.outsideWrites.write([
      {
        sql: `UPDATE publication SET failingSince = NULL, lastError = NULL
  WHERE pageId = ?1 AND failingSince IS NOT NULL`,
        values: [page.id],
      },
    ]);
  }

  /** Notes since when publishing fails, and why it did the last time. {@inheritDoc ITickPart.noteFailure} */
  async noteFailure(reason: string): Promise<void> {
    const page = await readPage(this.store.reader);
    if (page === null) return;
    await this.store.outsideWrites.write([
      {
        sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, failingSince, lastError)
  VALUES (?1, ?2, 0, ?3, ?4)
  ON CONFLICT (pageId) DO UPDATE SET
    failingSince = COALESCE(failingSince, excluded.failingSince), lastError = excluded.lastError`,
        values: [page.id, createStatusId(this.random), this.clock.now().getTime(), reason],
      },
    ]);
  }

  /**
   * Looks for a change that readers do not have yet, whoever made it: this server, another one or a command on the host.
   *
   * @returns the page's revision; `null` when the newest one is public.
   */
  async findUnpublishedRevision(): Promise<number | null> {
    const [page] = await this.store.reader.readAll<IUnpublishedRevisionRow>({
      sql: `SELECT revision FROM page LEFT JOIN publication ON publication.pageId = page.id
  WHERE revision > COALESCE(publishedRevision, 0) ORDER BY page.id LIMIT 1`,
      values: [],
    });
    return page?.revision ?? null;
  }
}
