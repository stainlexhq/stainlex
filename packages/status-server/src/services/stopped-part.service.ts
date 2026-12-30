import type { IStatusStatement, IStatusStore } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { IStoppedPartClaim } from '../interfaces/i-stopped-part-claim.js';
import type { IStoppedPartRow } from '../interfaces/i-stopped-part-row.js';

/** How long one caller has to tell the team before another may: longer than a slow mail server takes. */
const claimDurationMs = 2 * 60_000;

/** Holds for a row that nobody is telling the team about. A claim from an impossibly late time does not count. */
const isUnclaimed = '(claimedAt IS NULL OR claimedAt NOT BETWEEN ?2 AND ?3)';

/**
 * Remembers which parts do not work and whether the team knows, over a restart and for two servers (F50, design part 3
 * §16.1): one row in `stoppedPart` for each, written outside the page content.
 *
 * @remarks
 * Whoever wants to tell the team claims the row first, tells, and then confirms. A server that dies in between leaves a
 * claim that runs out, so the message is sent late, or in the worst case twice, and never lost.
 */
export class StoppedPartService {
  /**
   * @param store - holds the rows.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly clock: IClock,
  ) {}

  /**
   * Notes that a part does not work, and claims telling the team.
   *
   * @param part - the part, or one thing about it, by a name that begins with the part's.
   * @returns the claim; `null` when the team knows already or somebody else is telling it.
   */
  async claimStop(part: string): Promise<IStoppedPartClaim | null> {
    const row = await this.read(part);
    if (row?.isTold === 1) {
      return null;
    }
    const atMs = this.clock.now().getTime();
    await this.store.outsideWrites.write([
      {
        sql: 'INSERT OR IGNORE INTO stoppedPart (part, stoppedAt) VALUES (?1, ?2)',
        values: [part, atMs],
      },
    ]);
    return this.claim(row ?? { part, stoppedAt: atMs, isTold: 0, claimedAt: null });
  }

  /**
   * Notes that a part works, and claims telling the team if it was told of the stop.
   *
   * @param part - the part.
   * @returns the claim; `null` when there is nothing to tell or somebody else is telling it.
   */
  async claimBack(part: string): Promise<IStoppedPartClaim | null> {
    const row = await this.read(part);
    if (row === null) {
      return null;
    }
    if (row.isTold === 1) {
      return this.claim(row);
    }
    // Nobody heard of the stop, so nobody needs to hear of its end.
    await this.store.outsideWrites.write([
      this.guardByClaim('DELETE FROM stoppedPart WHERE part = ?1 AND isTold = 0', part),
    ]);
    return null;
  }

  /**
   * Notes that the team was told that a part does not work.
   *
   * @param part - the part.
   */
  async confirmStopTold(part: string): Promise<void> {
    await this.store.outsideWrites.write([
      {
        sql: 'UPDATE stoppedPart SET isTold = 1, claimedAt = NULL WHERE part = ?1',
        values: [part],
      },
    ]);
  }

  /**
   * Forgets a part, once the team was told that it works again.
   *
   * @param part - the part.
   */
  async confirmBackTold(part: string): Promise<void> {
    await this.store.outsideWrites.write([
      { sql: 'DELETE FROM stoppedPart WHERE part = ?1', values: [part] },
    ]);
  }

  /**
   * Lists what is noted as not working.
   *
   * @param prefix - what the names begin with.
   * @returns the names.
   */
  async listStopped(prefix: string): Promise<string[]> {
    const rows = await this.store.reader.readAll<Pick<IStoppedPartRow, 'part'>>({
      sql: 'SELECT part FROM stoppedPart WHERE substr(part, 1, length(?1)) = ?1 ORDER BY part',
      values: [prefix],
    });
    return rows.map(({ part }) => part);
  }

  /** @returns the part's row, or `null` when it works as far as anybody knows. */
  private async read(part: string): Promise<IStoppedPartRow | null> {
    const [row] = await this.store.reader.readAll<IStoppedPartRow>({
      sql: 'SELECT part, stoppedAt, isTold, claimedAt FROM stoppedPart WHERE part = ?1',
      values: [part],
    });
    return row ?? null;
  }

  /** Claims a row that is still as it was read; of two callers one gets it. */
  private async claim({
    part,
    stoppedAt,
    isTold,
    claimedAt,
  }: IStoppedPartRow): Promise<IStoppedPartClaim | null> {
    const claimedAtMs = this.clock.now().getTime();
    const statement = this.guardByClaim(
      'UPDATE stoppedPart SET claimedAt = ?4 WHERE part = ?1 AND isTold = ?5',
      part,
    );
    const [changedRows] = await this.store.outsideWrites.write([
      { ...statement, values: [...statement.values, claimedAtMs, isTold] },
    ]);
    return changedRows === 1
      ? { stoppedAtMs: stoppedAt, claimedAtMs, isFirst: claimedAt === null }
      : null;
  }

  /** Limits a statement to a row that nobody has claimed; it adds the placeholders `?2` and `?3`. */
  private guardByClaim(sql: string, part: string): IStatusStatement {
    const nowMs = this.clock.now().getTime();
    return {
      sql: `${sql} AND ${isUnclaimed}`,
      values: [part, nowMs - claimDurationMs, nowMs + claimDurationMs],
    };
  }
}
