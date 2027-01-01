import { DomainException } from '@stainlex/diagnostics';
import { type ILease, type LeaseName, logLine, toSafeText } from '@stainlex/status';

import { tickTimes } from '../constants/tick-times.constant.js';
import { TickPartOutcome } from '../enums/tick-part-outcome.enum.js';
import { TickPartTimedOutException } from '../exceptions/tick-part-timed-out.exception.js';
import type { IEndedPart } from '../interfaces/i-ended-part.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import type { ITickServices } from '../interfaces/i-tick-services.js';
import { describeFailure } from './describe-failure.function.js';
import { whileGoingOn } from './while-going-on.function.js';
import { withinTime } from './within-time.function.js';

/**
 * Does everything the server does by itself, once (F50, design part 1 §1 and part 3 §16.1). On Node `TickLoopService`
 * calls it, on Workers the platform's own timer.
 *
 * @remarks
 * The parts run side by side, each under its own lease, so one that fails or hangs holds up none of the others, but for a
 * part that goes by what it finds. Nothing
 * here rejects.
 */
export class TickService {
  /** The work that is under way here, by its lease: without the messages about how it ended, which can take minutes. */
  private readonly work = new Map<LeaseName, Promise<boolean>>();

  /** What was begun and nobody waits for any more. */
  private readonly leftBehind = new Set<Promise<unknown>>();

  /**
   * @param parts - the jobs.
   * @param services - the leases, and whoever wants to know how it went.
   */
  constructor(
    private readonly parts: readonly ITickPart[],
    private readonly services: ITickServices,
  ) {}

  /**
   * Runs every part, and pings the heartbeat if none failed.
   *
   * @param signal - ends the ping when the server stops; the parts always get to their end.
   */
  async runTick(signal: AbortSignal): Promise<void> {
    const outcomes = await Promise.all(this.startParts());
    this.services.health.noteTickFinished();
    if (!outcomes.includes(TickPartOutcome.failed)) {
      await this.services.heartbeat?.ping(signal);
    }
  }

  /**
   * Waits for what nobody waited for any more.
   *
   * @returns once nothing of it is under way; the database may be closed then.
   */
  async waitUntilIdle(): Promise<void> {
    await Promise.all(this.leftBehind);
  }

  /** Starts every part, one that goes by another as soon as the work of that is over, however it ended. */
  private startParts(): Array<Promise<TickPartOutcome>> {
    const free = this.parts.filter(({ runsAfter }) => runsAfter === undefined);
    const outcomes = free.map((part) => this.runInTick(part));
    const later = this.parts.filter(({ runsAfter }) => runsAfter !== undefined);
    return [
      ...outcomes,
      ...later.map(async (part) => {
        if (part.runsAfter !== undefined) await this.waitForWork(part.runsAfter);
        return this.work.has(part.leaseName) ? this.runAgain(part) : this.runInTick(part);
      }),
    ];
  }

  /**
   * Runs a part, and waits for its work only so long: the first publishing of a large page can go on for many minutes, and the
   * server is well meanwhile. The rest gets to its end alone.
   */
  private async runInTick(part: ITickPart): Promise<TickPartOutcome> {
    const run = this.runPart(part);
    this.leaveBehind(run);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const isLong = new Promise<TickPartOutcome>((resolve) => {
      timer = setTimeout(() => {
        // Without work under way, what takes so long is a message about how it ended.
        if (this.work.has(part.leaseName)) resolve(TickPartOutcome.heldElsewhere);
      }, tickTimes.longPartMs);
    });
    try {
      return await Promise.race([run, isLong]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Runs a part of which a change has begun a run, once that is over: it began before there was anything to go by. The tick
   * waits only so long for both together, or two slow runs would make the server look dead. The rest gets to its end alone.
   */
  private async runAgain(part: ITickPart): Promise<TickPartOutcome> {
    const run = this.waitForWork(part.leaseName).then(() => this.runPart(part));
    this.leaveBehind(run);
    return withinTime(run, tickTimes.partTimeoutMs, () => new TickPartTimedOutException()).catch(
      () => TickPartOutcome.heldElsewhere,
    );
  }

  /** Lets something get to its end alone. */
  private leaveBehind(run: Promise<unknown>): void {
    this.leftBehind.add(run);
    void run.finally(() => this.leftBehind.delete(run));
  }

  /** Waits for the work under a lease that is under way here, however it ends. */
  private async waitForWork(leaseName: LeaseName): Promise<void> {
    await this.work.get(leaseName)?.catch(() => false);
  }

  /**
   * Runs one part now, unless its work is under way.
   *
   * @param part - the part.
   * @returns how it ended. The log and the team know of a failure by then.
   */
  async runPart(part: ITickPart): Promise<TickPartOutcome> {
    const { outcome, telling } = await this.endPart(part);
    await telling;
    return outcome;
  }

  /**
   * Runs one part now, as {@link runPart}, and leaves the message about it to get to its end alone.
   *
   * @param part - the part.
   * @returns how it ended. The log knows of a failure by then.
   */
  async runPartOnly(part: ITickPart): Promise<TickPartOutcome> {
    const { outcome, telling } = await this.endPart(part);
    this.leaveBehind(telling);
    return outcome;
  }

  /** Runs one part to the end of its work, unless that is under way, and begins to tell the team what it should hear of it. */
  private async endPart(part: ITickPart): Promise<IEndedPart> {
    const { alerts } = this.services;
    try {
      if (!(await this.runAlone(part))) {
        return { outcome: TickPartOutcome.heldElsewhere, telling: Promise.resolve() };
      }
    } catch (error) {
      const reason = await this.noteFailure(part, error);
      return {
        outcome: TickPartOutcome.failed,
        telling: alerts.tellStopped(part.configPart, reason),
      };
    }
    return { outcome: TickPartOutcome.done, telling: this.tellDone(part) };
  }

  /** Tells the team that a part works again, if it was told of a stop, and what the run found. */
  private async tellDone(part: ITickPart): Promise<void> {
    await Promise.all([this.services.alerts.tellBack(part.configPart), part.tellFindings?.()]);
  }

  /** @returns whether the part ran, which it does not while its work is under way here or elsewhere; rejects when it failed. */
  private async runAlone(part: ITickPart): Promise<boolean> {
    if (this.work.has(part.leaseName)) return false;
    const work = this.runUnderLease(part);
    this.work.set(part.leaseName, work);
    try {
      return await work;
    } finally {
      this.work.delete(part.leaseName);
    }
  }

  /** @returns whether the lease was free and the part ran; rejects when the part failed. */
  private async runUnderLease(part: ITickPart): Promise<boolean> {
    const lease = await this.services.leases.take(part.leaseName);
    if (lease === null) {
      return false;
    }
    const renewal = setInterval(() => void this.renew(lease), tickTimes.leaseRenewalMs);
    try {
      await whileGoingOn(
        (noteProgress) => part.run(noteProgress),
        tickTimes.partTimeoutMs,
        () => new TickPartTimedOutException(),
      );
    } catch (error) {
      // A part that nobody waits for may still be at work, so its lease is left to run out.
      if (!(error instanceof TickPartTimedOutException)) {
        await this.giveUp(lease);
      }
      throw error;
    } finally {
      clearInterval(renewal);
    }
    await this.giveUp(lease);
    return true;
  }

  /** Renews a lease. If that fails, the lease runs out, and the part is safe to run twice. */
  private async renew(lease: ILease): Promise<void> {
    await this.services.leases.renew(lease).catch(() => false);
  }

  /** Frees a lease. If that fails, it runs out by itself, and how the part ended is what counts. */
  private async giveUp(lease: ILease): Promise<void> {
    await this.services.leases.giveUp(lease).catch(() => undefined);
  }

  /** Writes a failure to the log and keeps it for the admin. @returns the reason, for the team. */
  private async noteFailure(part: ITickPart, error: unknown): Promise<string> {
    const { reportFailure } = this.services;
    const code = error instanceof DomainException ? error.code : 'internalFault';
    const reason = toSafeText(describeFailure(error));
    reportFailure(logLine`${code}: the part ${part.configPart} failed. ${reason}`);
    try {
      await part.noteFailure(reason);
    } catch (noteError) {
      reportFailure(
        logLine`That ${part.configPart} failed could not be kept. ${describeFailure(noteError)}`,
      );
    }
    return reason;
  }
}
