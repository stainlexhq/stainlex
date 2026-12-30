import {
  createStatusId,
  type EmergencyConflictService,
  type IStatusModuleParts,
  type IStatusStore,
  LeaseName,
  type PublishPassService,
  type RestoreCatchUpService,
  StatusConfigPart,
} from '@stainlex/status';

import { conflictWords } from '../constants/conflict-words.constant.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import type { IUnpublishedRevisionRow } from '../interfaces/i-unpublished-revision-row.js';
import { describeConflict } from './conflict-title.function.js';
import { readPage } from './read-page.function.js';
import type { TeamAlertService } from './team-alert.service.js';

/** What finds the changes that did not fit, and tells the team. */
interface IPublishingTeamParts {
  conflicts: Pick<EmergencyConflictService, 'list'>;
  alerts: Pick<TeamAlertService, 'tellTroubles'>;
}

/** What the part publishes with. */
interface IPublishers {
  /** Makes the publisher of a page. */
  createPass: (pageId: string) => Pick<PublishPassService, 'publish'>;
  /** Catches a restored database up first. */
  catchUp: Pick<RestoreCatchUpService, 'prepare'>;
}

/** Publishes the page: once a minute, and at once after a change (F50, design part 1 §5.1). */
export class PublishingPartService implements ITickPart {
  readonly leaseName = LeaseName.publish;

  readonly configPart = StatusConfigPart.publishing;

  /** So that a server that starts does not first publish every listed status page as unknown. */
  readonly runsAfter = LeaseName.linkedPages;

  private pass: Pick<PublishPassService, 'publish'> | null = null;

  /**
   * @param store - the store of the open database.
   * @param publishers - make the publisher of a page, once its id is known, and what comes before its pass.
   * @param parts - the clock, and the randomness for the publisher's id, when a page fails before its first pass began.
   * @param team - finds the changes that did not fit, and tells the team of each once.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly publishers: IPublishers,
    private readonly parts: IStatusModuleParts,
    private readonly team: IPublishingTeamParts,
  ) {}

  /** Runs one pass, and notes that publishing works. Before the set-up there is no page, and nothing to do. */
  async run(): Promise<void> {
    const page = await readPage(this.store.reader);
    if (page === null) return;
    // After a restore the page stays as it is until an owner has looked at what it no longer shows.
    if (!(await this.publishers.catchUp.prepare(page.id))) return;
    this.pass ??= this.publishers.createPass(page.id);
    try {
      await this.pass.publish();
    } finally {
      await this.tellConflicts();
    }
    await this.store.outsideWrites.write([
      {
        sql: `UPDATE publication SET failingSince = NULL, lastError = NULL
  WHERE pageId = ?1 AND failingSince IS NOT NULL`,
        values: [page.id],
      },
    ]);
  }

  /**
   * Tells the team of changes made without the admin that wait for a person (F50, design part 1 §5.4), and that they are
   * settled. It goes by the database, so a change that was found by a pass that failed later is told of too.
   */
  private async tellConflicts(): Promise<void> {
    const conflicts = await this.team.conflicts.list();
    const troubles = conflicts.map((conflict) => ({
      code: 'Status/EmergencyConflict',
      subject: `${describeConflict(conflict)} (${conflict.id})`,
      reason: conflictWords.reason(conflict.reason),
    }));
    await this.team.alerts.tellTroubles(this.configPart, troubles, []);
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
        values: [
          page.id,
          createStatusId(this.parts.random),
          this.parts.clock.now().getTime(),
          reason,
        ],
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
