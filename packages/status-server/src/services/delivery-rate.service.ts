import type { IClock } from '@stainlex/writer-kit';

/** Spreads messages evenly, at most so many in a second (F50, design part 2 §10.2). */
export class DeliveryRateService {
  private readonly spacingMs: number;

  /** The first moment that nobody has taken yet. */
  private nextTurnAtMs = 0;

  /**
   * @param perSecond - `email.perSecond` of `status.yml`.
   * @param longestLine - how many wait at once at most.
   * @param clock - the only source of now.
   */
  constructor(
    perSecond: number,
    private readonly longestLine: number,
    private readonly clock: IClock,
  ) {
    this.spacingMs = 1_000 / perSecond;
  }

  /**
   * Waits until the next message may go. What was not used is not made up for: after a rest there is no rush.
   *
   * @returns once it is the caller's turn.
   */
  async waitForTurn(): Promise<void> {
    const nowMs = this.clock.now().getTime();
    const waitMs = this.nextTurnAtMs - nowMs;
    // A wait that is longer than the line is what a clock that was set back leaves.
    const isWaiting = waitMs > 0 && waitMs <= this.longestLine * this.spacingMs;
    const turnAtMs = isWaiting ? this.nextTurnAtMs : nowMs;
    this.nextTurnAtMs = turnAtMs + this.spacingMs;
    if (isWaiting) await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}
