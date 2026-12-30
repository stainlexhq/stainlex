import type { IClock } from '@stainlex/writer-kit';

import { clockTimes } from '../constants/clock-times.constant.js';
import type { ICatchUpGate } from '../ports/catch-up-gate.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/** When the changes made without the admin were last taken in. */
interface ITakenInRow {
  takenInAt: number | null;
}

/**
 * Opens while everything written without the admin has been taken in (F50, design part 1 §5.4). Make one when the server
 * starts: what was read before that does not count.
 *
 * @remarks
 * It goes by `publication.takenInAt`, which the publishing pass sets each time it has read `emergency/` to the end. So a pass
 * of a command on the host counts too, and a store that refuses only writes shuts nothing.
 */
export class CatchUpGateService implements ICatchUpGate {
  private readonly startedAtMs: number;

  /**
   * @param reader - reads when the last good read was.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly clock: IClock,
  ) {
    this.startedAtMs = clock.now().getTime();
  }

  /** {@inheritDoc ICatchUpGate.isCaughtUp} */
  async isCaughtUp(pageId: string): Promise<boolean> {
    const takenInAt = await this.readTakenInAt(pageId).catch(() => null);
    if (takenInAt === null || takenInAt < this.startedAtMs) return false;
    const ageMs = this.clock.now().getTime() - takenInAt;
    // One that is still to come was noted by a clock that was wrong.
    return ageMs >= 0 && ageMs <= clockTimes.caughtUpForMs;
  }

  private async readTakenInAt(pageId: string): Promise<number | null> {
    const [row] = await this.reader.readAll<ITakenInRow>({
      sql: 'SELECT takenInAt FROM publication WHERE pageId = ?1',
      values: [pageId],
    });
    return row?.takenInAt ?? null;
  }
}
