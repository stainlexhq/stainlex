import { type ILease, type IStatusStore, LeaseName } from '@stainlex/status';

import { ImportUnderWayException } from '../exceptions/import-under-way.exception.js';

/** Keeps imports apart while they write (F50, design part 3 §13): from Statuspage, and from a list. */
export class ImportLeaseService {
  /** @param leases - has the lease that every import goes by. */
  constructor(private readonly leases: IStatusStore['leases']) {}

  /**
   * Writes under the lease. Look at the database only in there: before, another import may still have changed it.
   *
   * @param held - the lease of a caller who holds it for more than this, and gives it up; `null` to take it for this alone.
   * @param work - the writing. It calls what it is given before each piece, which throws when the lease was lost.
   * @returns what the work gives.
   * @throws {ImportUnderWayException} when another import has the lease, or took it meanwhile.
   */
  async hold<TResult>(
    held: ILease | null,
    work: (beforeWrite: () => Promise<void>) => Promise<TResult>,
  ): Promise<TResult> {
    const lease = held ?? (await this.leases.take(LeaseName.import));
    if (lease === null) throw new ImportUnderWayException();
    try {
      return await work(async () => {
        if (!(await this.leases.renew(lease))) throw new ImportUnderWayException();
      });
    } finally {
      if (held === null) await this.leases.giveUp(lease);
    }
  }
}
