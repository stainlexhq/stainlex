import type { ICatchUpGate, IStatusReader } from '@stainlex/status';

/** The newest row of the queue. */
interface ILastRow {
  lastRow: number | null;
}

/**
 * Holds what already waited when this server started, until its first pass has compared the database with the public page (F50,
 * design part 2 §10.2).
 *
 * @remarks
 * Somebody may have put an old copy of the database in place by hand. Its queue went out long ago, and only the pass finds out.
 * What was there is told by the row and not by its time, since the clock of the other server may have been wrong. While the
 * public store cannot be reached, it stays held.
 */
export class DeliveryHoldService {
  /** The newest row at the start; `null` until the first look. */
  private lastRowAtStart: number | null = null;

  /** Whether a pass has compared since the start. That stays so, whatever happens to the public store later. */
  private isCompared = false;

  /**
   * @param reader - reads the queue.
   * @param gate - says whether a pass has read the public page since the start.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly gate: ICatchUpGate,
  ) {}

  /**
   * Ask before anything new joins the queue.
   *
   * @param pageId - the page.
   * @returns the last row that is held; 0 for none.
   */
  async readHeldUpTo(pageId: string): Promise<number> {
    if (this.isCompared) return 0;
    const lastRow = this.lastRowAtStart ?? (await this.readLastRow());
    this.lastRowAtStart = lastRow;
    this.isCompared = await this.gate.isCaughtUp(pageId);
    return this.isCompared ? 0 : lastRow;
  }

  private async readLastRow(): Promise<number> {
    const [row] = await this.reader.readAll<ILastRow>({
      sql: 'SELECT max(rowid) AS lastRow FROM delivery',
      values: [],
    });
    return row?.lastRow ?? 0;
  }
}
