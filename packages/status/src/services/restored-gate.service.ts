import type { ICatchUpGate } from '../ports/catch-up-gate.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/**
 * Keeps the gate shut after `status restore`, until an owner has looked at the restored page (F50, design part 3 §16.2).
 *
 * @remarks
 * The database is older than what people did last. Downtime in it may have been cancelled since, and subscribers may have left.
 * So whatever happens by itself and reaches readers or subscribers asks this gate: the clock's steps, incidents the monitor
 * opens, and the queue of email.
 */
export class RestoredGateService implements ICatchUpGate {
  /**
   * @param reader - reads the mark of the restore.
   * @param gate - says whether what was written without the admin is taken in.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly gate: ICatchUpGate,
  ) {}

  /** {@inheritDoc ICatchUpGate.isCaughtUp} */
  async isCaughtUp(pageId: string): Promise<boolean> {
    const restored = await this.reader.readAll({
      sql: 'SELECT 1 FROM publication WHERE pageId = ?1 AND restoredAt IS NOT NULL',
      values: [pageId],
    });
    return restored.length === 0 && this.gate.isCaughtUp(pageId);
  }
}
