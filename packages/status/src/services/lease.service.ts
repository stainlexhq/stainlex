import type { IClock, IRandom } from '@stainlex/writer-kit';

import { leaseTimes } from '../constants/lease-times.constant.js';
import type { LeaseName } from '../enums/lease-name.enum.js';
import type { ILease } from '../interfaces/i-lease.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { OutsideWriteService } from './outside-write.service.js';
import { createStatusId } from './status-id.function.js';

/**
 * Lets one of several copies of a job run at a time (F50, design part 1 §1): two servers by mistake, two overlapping
 * Workers, or two ticks of one server.
 *
 * @remarks
 * A lease is one row with an end. Each step is one statement that checks and writes, so of two takers one wins. Nobody
 * waits: whoever gets none leaves the job to the next tick.
 *
 * - **A holder that died** loses its lease at the end, at most `leaseTimes.durationMs` later.
 * - **A lease in a copy** of the database file holds nobody up. Each names the file it was taken in, and its holder renews it
 *   there and nowhere else. So a lease that names another file than this one has no holder here, on whatever machine it is.
 * - **A job that takes longer** renews, and stops as soon as {@link LeaseService.renew} says that the lease is lost.
 * - **A clock that is off** by less than the time a lease has left changes nothing. One further ahead can take a lease
 *   that is still held, and an end impossibly far away does not count. So the work under a lease must also be safe when
 *   done twice, as a content write is by its id and a publish by its entity tag: a lease saves work, it proves nothing.
 */
export class LeaseService {
  /**
   * @param outsideWrites - writes the lease rows.
   * @param clock - the only source of now.
   * @param random - for the holders' ids.
   * @param fileId - which file the database is; `null` when nobody can tell, and then every lease counts.
   */
  constructor(
    private readonly outsideWrites: OutsideWriteService,
    private readonly clock: IClock,
    private readonly random: IRandom,
    private readonly fileId: string | null,
  ) {}

  /**
   * Takes a job's lease if it is free, if its end has passed, or if it was taken in another file.
   *
   * @param name - the job.
   * @returns the lease, to renew and give up; `null` when somebody else holds it.
   */
  async take(name: LeaseName): Promise<ILease | null> {
    const lease: ILease = { name, holder: createStatusId(this.random) };
    const nowMs = this.clock.now().getTime();
    const isTaken = await this.changesRow({
      sql: `INSERT INTO lease (id, holder, expiresAt, fileId) VALUES (?1, ?2, ?3, ?6)
  ON CONFLICT (id) DO UPDATE SET holder = excluded.holder, expiresAt = excluded.expiresAt, fileId = excluded.fileId
  WHERE lease.expiresAt <= ?4 OR lease.expiresAt > ?5 OR lease.fileId <> ?6`,
      values: [
        ...[lease.name, lease.holder, nowMs + leaseTimes.durationMs],
        ...[nowMs, nowMs + leaseTimes.longestBelievedMs, this.fileId],
      ],
    });
    return isTaken ? lease : null;
  }

  /**
   * Gives a held lease its full time again. A lease past its end that nobody took is still the holder's.
   *
   * @param lease - the lease.
   * @returns whether it is still held; on `false` somebody else has it, and the job must stop.
   */
  renew(lease: ILease): Promise<boolean> {
    return this.changesRow({
      sql: 'UPDATE lease SET expiresAt = ?3 WHERE id = ?1 AND holder = ?2',
      values: [lease.name, lease.holder, this.clock.now().getTime() + leaseTimes.durationMs],
    });
  }

  /**
   * Frees a lease at the end of the job, so that the next one need not wait. Does nothing to a lease somebody else has.
   *
   * @param lease - the lease.
   */
  async giveUp(lease: ILease): Promise<void> {
    await this.changesRow({
      sql: 'DELETE FROM lease WHERE id = ?1 AND holder = ?2',
      values: [lease.name, lease.holder],
    });
  }

  /** Runs one statement on a lease's row and says whether it changed it. */
  private async changesRow(statement: IStatusStatement): Promise<boolean> {
    const [changedRows] = await this.outsideWrites.write([statement]);
    return changedRows === 1;
  }
}
