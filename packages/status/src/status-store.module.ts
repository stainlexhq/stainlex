import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import type { IStatusStore } from './interfaces/i-status-store.js';
import type { IStatusDatabase } from './ports/status-database.port.js';
import { ChangeLogService } from './services/change-log.service.js';
import { ContentWriteService } from './services/content-write.service.js';
import { LeaseService } from './services/lease.service.js';
import { OutsideWriteService } from './services/outside-write.service.js';
import { StatusReadService } from './services/status-read.service.js';

/**
 * Puts the rule of design part 1 §4.2 around an open database (F50): the one place that hands it on.
 *
 * @param database - the open database, its schema up to date.
 * @param parts - the clock and the randomness.
 * @returns the services through which everything else reads and writes it.
 */
export function createStatusStore(
  database: IStatusDatabase,
  { clock, random }: IStatusModuleParts,
): IStatusStore {
  const reader = new StatusReadService(database);
  const changeLog = new ChangeLogService(reader);
  const outsideWrites = new OutsideWriteService(database, changeLog, clock);
  return {
    reader,
    contentWrites: new ContentWriteService(database, reader, changeLog, { clock, random }),
    outsideWrites,
    leases: new LeaseService(outsideWrites, clock, random, database.fileId ?? null),
  };
}
