import { DomainException } from '@stainlex/diagnostics';
import { type ILease, type LeaseName, logLine, toSafeText } from '@stainlex/status';

import { tickTimes } from '../constants/tick-times.constant.js';
import { TickPartOutcome } from '../enums/tick-part-outcome.enum.js';
import { TickPartTimedOutException } from '../exceptions/tick-part-timed-out.exception.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import type { ITickServices } from '../interfaces/i-tick-services.js';
import { describeFailure } from './describe-failure.function.js';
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
  /** The runs that are under way here, by their lease. */
  private readonly runs = new Map<LeaseName, Promise<TickPartOutcome>>();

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
   * Starts every part, one that goes by another as soon as that is over, however it ended. If a change has begun a run of it
   * meanwhile, that run comes to its end first: it began before there was anything to go by.
   */
  private startParts(): Array<Promise<TickPartOutcome>> {
    const free = this.parts.filter(({ runsAfter }) => runsAfter === undefined);
    const runs = new Map(free.map((part) => [part.leaseName, this.runPart(part)]));
    const later = this.parts.filter(({ runsAfter }) => runsAfter !== undefined);
    return [
      ...runs.values(),
      ...later.map(async (part) => {
        if (part.runsAfter !== undefined) await runs.get(part.runsAfter);
        await this.runs.get(part.leaseName);
        return this.runPart(part);
      }),
    ];
  }

  /**
   * Runs one part now, unless a run of it is under way.
   *
   * @param part - the part.
   * @returns how it ended. The log and the team know of a failure by then.
   */
  async runPart(part: ITickPart): Promise<TickPartOutcome> {
    if (this.runs.has(part.leaseName)) return TickPartOutcome.heldElsewhere;
    const run = this.runOnce(part);
    this.runs.set(part.leaseName, run);
    try {
      return await run;
    } finally {
      this.runs.delete(part.leaseName);
    }
  }

  /** Runs one part, and tells whoever must know how it ended. */
  private async runOnce(part: ITickPart): Promise<TickPartOutcome> {
    try {
      if (!(await this.runUnderLease(part))) {
        return TickPartOutcome.heldElsewhere;
      }
    } catch (error) {
      await this.reportFailure(part, error);
      return TickPartOutcome.failed;
    }
    await this.services.alerts.tellBack(part.configPart);
    return TickPartOutcome.done;
  }

  /** @returns whether the lease was free and the part ran; rejects when the part failed. */
  private async runUnderLease(part: ITickPart): Promise<boolean> {
    const lease = await this.services.leases.take(part.leaseName);
    if (lease === null) {
      return false;
    }
    const renewal = setInterval(() => void this.renew(lease), tickTimes.leaseRenewalMs);
    try {
      await withinTime(part.run(), tickTimes.partTimeoutMs, () => new TickPartTimedOutException());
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

  /** Writes a failure to the log, keeps it for the admin and tells the team. */
  private async reportFailure(part: ITickPart, error: unknown): Promise<void> {
    const { alerts, reportFailure } = this.services;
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
    await alerts.tellStopped(part.configPart, reason);
  }
}
