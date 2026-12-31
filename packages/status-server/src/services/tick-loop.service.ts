import { tickTimes } from '../constants/tick-times.constant.js';
import { TickPartOutcome } from '../enums/tick-part-outcome.enum.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import type { DeliverySenderService } from './delivery-sender.service.js';
import { pause } from './pause.function.js';
import type { PublishingPartService } from './publishing-part.service.js';
import type { TickService } from './tick.service.js';

/**
 * Keeps a server at work (F50, design part 1 §1): a tick when it starts and once a minute, publishing at once after a
 * change, the emails to subscribers, and the messages to the team that have a loop of their own.
 *
 * @remarks
 * A change is found by its revision in the database and not by a call from whoever made it. So a change of a command on
 * the host counts too, and none is forgotten when the server stops in between.
 *
 * Publishing waits for no message to the team, since a mail server that does not answer takes half a minute for each.
 */
export class TickLoopService {
  private readonly stopping = new AbortController();

  private loops: Promise<unknown> = Promise.resolve();

  /** The newest change whose publishing was tried. After a failure the next tick tries again, and not every poll. */
  private triedRevision: number | null = null;

  /**
   * @param ticks - does the work.
   * @param publishing - the part that a change calls for.
   * @param deliveries - the part that sends the emails to subscribers; `null` while nobody can sign up.
   * @param messengers - the parts that do nothing but tell the team of something.
   */
  constructor(
    private readonly ticks: TickService,
    private readonly publishing: PublishingPartService,
    private readonly deliveries: DeliverySenderService | null,
    private readonly messengers: readonly ITickPart[],
  ) {}

  /** Starts the work; the first tick begins now. */
  start(): void {
    this.loops = Promise.all([
      this.keepTicking(),
      this.repeat(tickTimes.changePollMs, () => this.publishChange()),
      ...this.messengers.map((messenger) =>
        this.repeat(tickTimes.intervalMs, async () => void (await this.ticks.runPart(messenger))),
      ),
      ...(this.deliveries === null ? [] : [this.sendDeliveries(this.deliveries)]),
    ]);
  }

  /**
   * Begins nothing more, and lets what is under way get to its end.
   *
   * @returns once nothing is under way; the database may be closed then.
   */
  async stop(): Promise<void> {
    this.stopping.abort();
    await Promise.all([this.loops, this.deliveries?.stop()]);
    await this.ticks.waitUntilIdle();
  }

  /**
   * Begins a tick once a minute, also while an earlier one still waits for a message to the team: else the page would wait with it.
   * A part that is at work is not begun a second time.
   */
  private async keepTicking(): Promise<void> {
    const ticks = new Set<Promise<void>>();
    while (!this.stopping.signal.aborted) {
      const tick = this.ticks.runTick(this.stopping.signal).finally(() => ticks.delete(tick));
      ticks.add(tick);
      await this.pause(tickTimes.intervalMs);
    }
    await Promise.all(ticks);
  }

  /** Publishes a change that no run has tried yet. While another run is under way, the next poll looks again. */
  private async publishChange(): Promise<void> {
    // A database that cannot be read fails the tick too, which reports it once a minute.
    const revision = await this.publishing.findUnpublishedRevision().catch(() => null);
    if (revision === null || revision === this.triedRevision) {
      return;
    }
    if ((await this.ticks.runPartOnly(this.publishing)) !== TickPartOutcome.heldElsewhere) {
      this.triedRevision = revision;
    }
  }

  /** Sends the emails to subscribers as they come up. After a failure it waits as long as a tick. */
  private sendDeliveries(deliveries: DeliverySenderService): Promise<void> {
    return this.repeat(tickTimes.mailPollMs, async () => {
      // A look that fails is followed by a run, which fails too and is reported: else nobody would learn of it.
      const hasWork = await deliveries.hasWork().catch(() => true);
      if (hasWork && (await this.ticks.runPart(deliveries)) === TickPartOutcome.failed) {
        await this.pause(tickTimes.intervalMs);
      }
    });
  }

  /** Does some work again and again, never twice at once, until the server stops. */
  private async repeat(intervalMs: number, work: () => Promise<void>): Promise<void> {
    while (!this.stopping.signal.aborted) {
      await Promise.all([work(), this.pause(intervalMs)]);
    }
  }

  /** Waits, but no longer than until the server stops. */
  private pause(durationMs: number): Promise<void> {
    return pause(durationMs, this.stopping.signal);
  }
}
