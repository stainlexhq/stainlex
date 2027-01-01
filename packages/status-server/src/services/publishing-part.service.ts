import {
  createStatusId,
  type IStatusModuleParts,
  type IStatusStore,
  LeaseName,
  type PublishPassService,
  type RestoreCatchUpService,
  StatusConfigPart,
} from '@stainlex/status';

import type { ITickPart } from '../interfaces/i-tick-part.js';
import type { IUnpublishedRevisionRow } from '../interfaces/i-unpublished-revision-row.js';
import { isPublishingHeld } from './import-hold.function.js';
import type { PublishReportService } from './publish-report.service.js';
import { readPage } from './read-page.function.js';

/** What the part publishes with. */
interface IPublishers {
  /**
   * Makes the publisher of a page, which calls `noteAnswer` each time the store has answered, and publishes nothing of what it has read
   * while `isHeld` says so.
   */
  createPass: (
    pageId: string,
    noteAnswer: () => void,
    isHeld: () => Promise<boolean>,
  ) => Pick<PublishPassService, 'publish'>;
  /** Catches a restored database up first. */
  catchUp: Pick<RestoreCatchUpService, 'drainReports' | 'prepare'>;
}

/** Publishes the page: once a minute, and at once after a change (F50, design part 1 §5.1). */
export class PublishingPartService implements ITickPart {
  readonly leaseName = LeaseName.publish;

  readonly configPart = StatusConfigPart.publishing;

  /** So that a server that starts does not first publish every listed status page as unknown. */
  readonly runsAfter = LeaseName.linkedPages;

  private pass: Pick<PublishPassService, 'publish'> | null = null;

  /** Says that the present run goes on. */
  private noteProgress: (() => void) | null = null;

  /**
   * @param store - the store of the open database.
   * @param publishers - make the publisher of a page, once its id is known, and what comes before its pass.
   * @param parts - the clock, and the randomness for the publisher's id, when a page fails before its first pass began.
   * @param reports - brings what a pass found to the log and to the team.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly publishers: IPublishers,
    private readonly parts: IStatusModuleParts,
    private readonly reports: Pick<PublishReportService, 'note' | 'tellFindings'>,
  ) {}

  private get nowMs(): number {
    return this.parts.clock.now().getTime();
  }

  /**
   * Runs one pass, and notes that publishing works. Before the set-up there is no page, and nothing to do.
   *
   * @param noteProgress - called with each answer of the store: the first pass of a large page writes thousands of files.
   */
  async run(noteProgress: () => void): Promise<void> {
    this.noteProgress = noteProgress;
    const page = await readPage(this.store.reader);
    if (page === null) return;
    // After a restore the page stays as it is until an owner has looked at what it no longer shows.
    const { catchUp } = this.publishers;
    const isReady = await catchUp.prepare(page.id);
    this.reports.note(catchUp.drainReports());
    if (!isReady) return;
    // Before an import has brought the open incidents, the page would be green during an outage.
    if (await this.isHeld()) return;
    noteProgress();
    this.pass ??= this.publishers.createPass(
      page.id,
      () => this.noteProgress?.(),
      () => this.isHeld(),
    );
    const { diagnostics } = await this.pass.publish();
    this.reports.note(diagnostics);
    await this.store.outsideWrites.write([
      {
        sql: `UPDATE publication SET failingSince = NULL, lastError = NULL
  WHERE pageId = ?1 AND failingSince IS NOT NULL`,
        values: [page.id],
      },
    ]);
  }

  /** {@inheritDoc ITickPart.tellFindings} */
  tellFindings(): Promise<void> {
    return this.reports.tellFindings();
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
        values: [page.id, createStatusId(this.parts.random), this.nowMs, reason],
      },
    ]);
  }

  /**
   * Looks for a change that readers do not have yet, whoever made it: this server, another one or a command on the host.
   *
   * @returns the page's revision; `null` when the newest one is public, or while it must wait for an import.
   */
  async findUnpublishedRevision(): Promise<number | null> {
    const [page] = await this.store.reader.readAll<IUnpublishedRevisionRow>({
      sql: `SELECT revision FROM page LEFT JOIN publication ON publication.pageId = page.id
  WHERE revision > COALESCE(publishedRevision, 0) ORDER BY page.id LIMIT 1`,
      values: [],
    });
    if (page === undefined) return null;
    return (await this.isHeld()) ? null : page.revision;
  }

  /** @returns whether the page must wait for an import. */
  private isHeld(): Promise<boolean> {
    return isPublishingHeld(this.store.reader, this.nowMs);
  }
}
