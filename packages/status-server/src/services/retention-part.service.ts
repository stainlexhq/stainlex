import { type IStatusReader, LeaseName, type RetentionService } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { ServerJob } from '../enums/server-job.enum.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { readPage } from './read-page.function.js';

/** How long after the last old row is gone the next look comes. */
const restMs = 60 * 60_000;

/**
 * Deletes old rows, one batch a minute while there are any, and else looks once an hour (F50, design part 3 §16.4).
 *
 * @remarks
 * It changes nothing that the page shows, so it does not wait for the gate.
 */
export class RetentionPartService implements ITickPart {
  readonly leaseName = LeaseName.retention;

  readonly configPart = ServerJob.retention;

  /** When the next look is due. */
  private restsUntilMs = 0;

  /**
   * @param reader - finds the page.
   * @param retention - deletes the rows.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly retention: RetentionService,
    private readonly clock: IClock,
  ) {}

  /** Deletes a batch if it is time. Before the set-up there is no page, and nothing old. */
  async run(): Promise<void> {
    const nowMs = this.clock.now().getTime();
    // A rest that is longer than a rest is what a clock that was set back leaves.
    const isResting = nowMs < this.restsUntilMs && this.restsUntilMs - nowMs <= restMs;
    if (isResting) return;
    const page = await readPage(this.reader);
    if (page === null) return;
    const isMoreLeft = await this.retention.deleteOldRows(page.id);
    this.restsUntilMs = isMoreLeft ? nowMs : nowMs + restMs;
  }

  /** Keeps nothing: the log and the team have it, and the next minute tries again. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }
}
