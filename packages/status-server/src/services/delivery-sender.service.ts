import {
  type IStatusMailOutcome,
  LeaseName,
  logLine,
  mailRules,
  StatusConfigPart,
  StatusMailVerdict,
} from '@stainlex/status';

import { deliveryRules } from '../constants/delivery-rules.constant.js';
import { tickTimes } from '../constants/tick-times.constant.js';
import type { IClaimedDelivery } from '../interfaces/i-claimed-delivery.js';
import type { IDeliverySenderParts } from '../interfaces/i-delivery-sender-parts.js';
import type { IDueDelivery } from '../interfaces/i-due-delivery.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { readPage } from './read-page.function.js';

/** What the messages of one run know together. */
interface ISenderRun {
  /** After this it claims nothing more. */
  readonly endsAtMs: number;
  /** How many messages the provider was asked to take. */
  askedCount: number;
  /** Whether nothing can go out for now, so that the rest waits. */
  isHalted: boolean;
  /** Whether a message met trouble that may be about all, so that what was read before is in the wrong order. */
  isInDoubt: boolean;
  /** Whether the log has a line of a message that was not sent: one is enough. */
  isReported: boolean;
  /** Whether it has ended, with a message still on its way. */
  isOver: boolean;
}

/** The answers after which perhaps nothing more goes for now. */
const doubtfulVerdicts: ReadonlySet<StatusMailVerdict> = new Set([
  StatusMailVerdict.pause,
  StatusMailVerdict.uncertain,
]);

/**
 * Sends the queue of emails, one message to each person (F50, design part 2 §10.2).
 *
 * @remarks
 * - **Nobody is lost.** A message counts as sent only once the provider has taken it. One whose sender died in between is
 *   claimed again when its claim has run out.
 * - **Nothing goes twice,** but for that one case: a message is claimed right before it is sent, so at most
 *   `mailRules.connectionCount` were on their way when a sender died. They keep their `Message-ID`.
 * - **What is about every message pauses the queue,** and costs nobody an attempt. What is about one address holds up no other.
 *   One message alone does not show which it is. So another one is tried, and one at a time until the provider takes one.
 * - **Nothing goes before a test email has passed,** not even the mail that asks to confirm: `sendSwitch` says so.
 * - **The newest text wins.** It is read when the message is claimed, and whoever still waits for an older update of the same
 *   incident gets only the newest.
 * - **Nobody holds up the others.** A message on which the provider hangs keeps one connection busy. The others go on, and so
 *   does the next run.
 */
export class DeliverySenderService implements ITickPart {
  readonly leaseName = LeaseName.mail;

  readonly configPart = StatusConfigPart.email;

  private isStopping = false;

  /** When it last looked what the team should know; `null` before it was asked for the first time. */
  private lookedAtMs: number | null = null;

  /** The messages on their way, by notice and person: at most `mailRules.connectionCount`, over all runs. */
  private readonly onTheirWay = new Map<string, Promise<void>>();

  /** What went wrong with messages, until a run tells of it. */
  private readonly failures: Error[] = [];

  /** @param parts - what it works with. */
  constructor(private readonly parts: IDeliverySenderParts) {}

  /**
   * Lets the notices go whose time has come, and looks for anything to do. It is asked every second.
   *
   * @returns whether a run would do something.
   */
  async hasWork(): Promise<boolean> {
    const { holds, leases, noticeRelease, outcomes, reader, sweeps } = this.parts;
    const page = await readPage(reader);
    if (page === null) return false;
    const heldUpTo = await holds.readHeldUpTo(page.id);
    await noticeRelease.releaseDue(page.id);
    if (await sweeps.hasWork(page.id)) return true;
    if (await outcomes.hasExpired(page.id, heldUpTo)) return true;
    if (await this.hasNews()) return true;
    return (await this.maySend()) && leases.hasWork(page.id, heldUpTo);
  }

  /**
   * Claims nothing more, so that nothing goes twice after the server has stopped.
   *
   * @returns once the messages on their way are noted.
   */
  async stop(): Promise<void> {
    this.isStopping = true;
    await this.waitForAll();
  }

  /** Sends what is due, until nothing is, its time is over, or the provider takes nothing. Then the whole queue is paused. */
  async run(): Promise<void> {
    const { clock, reader, troubles } = this.parts;
    const page = await readPage(reader);
    if (page === null) return;
    const endsAtMs = clock.now().getTime() + deliveryRules.runMs;
    const run: ISenderRun = {
      ...{ endsAtMs, askedCount: 0, isHalted: false, isInDoubt: false },
      ...{ isReported: false, isOver: false },
    };
    let isMoreLeft = true;
    while (isMoreLeft && this.mayGoOn(run)) isMoreLeft = await this.sendBatch(page.id, run);
    // Only when its time is over does a run leave messages to the next one.
    if (run.isHalted || this.isStopping) await this.waitForAll();
    run.isOver = true;
    this.lookedAtMs = clock.now().getTime();
    await troubles.tellTeam(page.id);
    const failure = this.failures.shift();
    if (failure !== undefined) throw failure;
  }

  /** Keeps nothing: the log and the team have it, and the next run looks at everything again. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Sends one batch. The next one is read as soon as this one is on its way, and not when the last of it has arrived.
   *
   * @returns whether there may be more to do.
   */
  private async sendBatch(pageId: string, run: ISenderRun): Promise<boolean> {
    const heldUpTo = await this.updateNotices(pageId);
    const hasSwept = await this.sweep(pageId, heldUpTo, run);
    // What is not to be sent is ended while nothing may go out, too.
    if (!(await this.maySend())) return hasSwept;
    const due = await this.readBatch(pageId, heldUpTo);
    run.isInDoubt = false;
    const askedBefore = run.askedCount;
    const beganCount = await this.beginAll(due, pageId, run);
    // When there was no more to begin, the next look is worth it once a message is over, or some time has passed.
    const isAllBegun = due.length < deliveryRules.batchSize || beganCount === 0;
    if (isAllBegun && this.onTheirWay.size > 0) {
      await Promise.race([this.waitForOne(), this.parts.pause()]);
      return true;
    }
    // What is due and was not begun waits for something else, such as a newer update that is not out yet. The next run looks again.
    if (beganCount === 0) return hasSwept || run.isInDoubt;
    // Without a provider to wait for, one look after the other would keep the server from everything else.
    if (run.askedCount === askedBefore) await letOthersGoOn();
    return true;
  }

  /**
   * Finishes the notices that are over, and lets those go whose time has come. It comes before each batch, so that an update made
   * meanwhile takes the place of the one that is going out.
   *
   * @returns the last row that is held, as it was before anything new joined the queue.
   */
  private async updateNotices(pageId: string): Promise<number> {
    const { holds, noticeRelease, outcomes } = this.parts;
    await outcomes.finishNotices(pageId);
    const heldUpTo = await holds.readHeldUpTo(pageId);
    await noticeRelease.releaseDue(pageId);
    return heldUpTo;
  }

  /** Begins to send the messages of a batch, each as soon as a connection is free and the rate allows it. Gives how many. */
  private async beginAll(
    due: readonly IDueDelivery[],
    pageId: string,
    run: ISenderRun,
  ): Promise<number> {
    let beganCount = 0;
    const toSend = due.filter(({ isOutdated, isOvertaken }) => isOutdated + isOvertaken === 0);
    for (const delivery of toSend) {
      const key = `${delivery.noticeId} ${delivery.subscriberId}`;
      if (this.onTheirWay.has(key)) continue;
      while (this.onTheirWay.size >= (await this.countConnections())) await this.waitForOne();
      // The wait comes before the claim, so that a message is claimed for no longer than it takes to send.
      await this.parts.rate.waitForTurn();
      if (run.isInDoubt || !this.mayGoOn(run)) break;
      this.begin(key, delivery, pageId, run);
      beganCount += 1;
    }
    return beganCount;
  }

  /** @returns how many messages may be on their way at once: in doubt one, so that a provider that hangs costs no more. */
  private async countConnections(): Promise<number> {
    return (await this.parts.pauses.isInDoubt()) ? 1 : mailRules.connectionCount;
  }

  /** Keeps out of the way what is not to be sent, and lets the server answer requests in between. Gives whether there was any. */
  private async sweep(pageId: string, heldUpTo: number, run: ISenderRun): Promise<boolean> {
    const { sweeps } = this.parts;
    // What a newer update takes the place of comes first, since it is not lost when it is old.
    const sweepPiece = async (): Promise<boolean> =>
      (await sweeps.sweepPiece(pageId)) || this.endExpired(pageId, heldUpTo);
    let hasSwept = false;
    while (this.mayGoOn(run) && (await sweepPiece())) {
      hasSwept = true;
      await letOthersGoOn();
    }
    return hasSwept;
  }

  /** Ends a piece of what has waited for too long; gives whether there was any. */
  private async endExpired(pageId: string, heldUpTo: number): Promise<boolean> {
    const { outcomes, sendSwitch } = this.parts;
    if (!(await outcomes.hasExpired(pageId, heldUpTo))) return false;
    await outcomes.endExpired(pageId, heldUpTo, await sendSwitch.isOn());
    return true;
  }

  /** Reads what is due, and ends what turns out to be outdated. */
  private async readBatch(pageId: string, heldUpTo: number): Promise<IDueDelivery[]> {
    const { leases, sweeps } = this.parts;
    const due = await leases.listDue(pageId, heldUpTo);
    await leases.end(due.filter(({ isOutdated }) => isOutdated === 1));
    const overtaken = due.filter(({ isOvertaken }) => isOvertaken === 1);
    overtaken.forEach(({ noticeId }) => sweeps.compareAgain(noticeId));
    return due;
  }

  /** Begins to send a message, and does not wait for it. */
  private begin(key: string, delivery: IDueDelivery, pageId: string, run: ISenderRun): void {
    const sending = this.sendOne(delivery, run)
      // The run itself tells the team at its end.
      .then(() => (run.isOver && run.isInDoubt ? this.parts.troubles.tellTeam(pageId) : undefined))
      .catch((error: unknown) => {
        run.isHalted = true;
        this.failures.push(error instanceof Error ? error : new Error(String(error)));
      })
      .finally(() => this.onTheirWay.delete(key));
    this.onTheirWay.set(key, sending);
  }

  private async waitForOne(): Promise<void> {
    await Promise.race(this.onTheirWay.values());
  }

  private async waitForAll(): Promise<void> {
    await Promise.all(this.onTheirWay.values());
  }

  /** Claims one message; gives `null` when nobody may be sent anything, or somebody else has it. */
  private async claim(due: IDueDelivery, run: ISenderRun): Promise<IClaimedDelivery | null> {
    const { leases, sendSwitch } = this.parts;
    if (await sendSwitch.isOn()) return leases.claim(due);
    // The rest of the queue waits too. Without this the run would read it again and again.
    run.isHalted = true;
    return null;
  }

  /** Sends one message if nobody else has it. */
  private async sendOne(due: IDueDelivery, run: ISenderRun): Promise<void> {
    const { clock, mailer, mails, outcomes } = this.parts;
    const claimed = await this.claim(due, run);
    if (claimed === null) return;
    const mail = await mails.write(claimed);
    if (mail === null) return outcomes.drop(claimed);
    // A machine that slept in between has lost the claim, or may lose it while the message is on its way.
    if (clock.now().getTime() + mailRules.sendLimitMs > claimed.leaseUntil) return;
    run.askedCount += 1;
    const outcome = await mailer.send(mail);
    await outcomes.note(claimed, outcome);
    await this.follow(outcome, due, run);
  }

  /** Does what an answer means for the rest of the run. */
  private async follow(
    { reason, verdict }: IStatusMailOutcome,
    { subscriberId }: IDueDelivery,
    run: ISenderRun,
  ): Promise<void> {
    if (doubtfulVerdicts.has(verdict)) {
      run.isInDoubt = true;
      run.isHalted ||= await this.parts.pauses.isPaused();
    }
    if (verdict !== StatusMailVerdict.tryLater || run.isReported) return;
    run.isReported = true;
    this.parts.reportFailure(
      logLine`An email to the subscriber ${subscriberId} was not sent yet: ${reason ?? ''}`,
    );
  }

  /**
   * @returns whether the team may have something to hear, once a minute as for the parts of the tick: after the last message no run
   *   follows by itself.
   */
  private async hasNews(): Promise<boolean> {
    const { clock, troubles } = this.parts;
    const nowMs = clock.now().getTime();
    this.lookedAtMs ??= nowMs;
    return nowMs - this.lookedAtMs >= tickTimes.intervalMs && troubles.hasNoted();
  }

  /** @returns whether anything may go out now: the queue is not paused, and a test email has passed. */
  private async maySend(): Promise<boolean> {
    const { pauses, sendSwitch } = this.parts;
    return !(await pauses.isPaused()) && (await sendSwitch.isOn());
  }

  private mayGoOn({ endsAtMs, isHalted }: ISenderRun): boolean {
    return !this.isStopping && !isHalted && this.parts.clock.now().getTime() < endsAtMs;
  }
}

/** Lets the server answer requests between two pieces of work in the database, which hold up everything else. */
function letOthersGoOn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
