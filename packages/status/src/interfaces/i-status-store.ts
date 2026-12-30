import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ContentWriteService } from '../services/content-write.service.js';
import type { LeaseService } from '../services/lease.service.js';
import type { OutsideWriteService } from '../services/outside-write.service.js';

/**
 * The status database as every other service gets it (F50, design part 1 §4.2).
 *
 * @remarks
 * There is no way in here to write page content but `contentWrites`. The database itself is not a member on purpose.
 */
export interface IStatusStore {
  /** Reads anything, and refuses a statement that writes. */
  readonly reader: IStatusReader;
  /** Changes what a reader of the page could see. */
  readonly contentWrites: ContentWriteService;
  /** Changes everything else, such as sessions, and refuses page content. */
  readonly outsideWrites: OutsideWriteService;
  /** Keeps a job from running twice at once. */
  readonly leases: LeaseService;
}
