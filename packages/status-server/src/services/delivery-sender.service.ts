import {
  LeaseName,
  logLine,
  mailRules,
  StatusConfigPart,
  StatusMailVerdict,
} from '@stainlex/status';

import { deliveryRules } from '../constants/delivery-rules.constant.js';
import type { IDeliverySenderParts } from '../interfaces/i-delivery-sender-parts.js';
import type { IDueDelivery } from '../interfaces/i-due-delivery.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { readPage } from './read-page.function.js';

/** What the connections of one run know together. */
interface ISenderRun {
  /** After this it claims nothing more. */
  readonly endsAtMs: number;
  /** Whether nothing can go out for now, so that the rest waits. */
  isHalted: boolean;
  /** Whether the log has a line of a message that was not sent: one is enough. */
  isReported: boolean;
}

/** The answers after which nothing more goes for now. */
const haltingVerdicts: ReadonlySet<StatusMailVerdict> = new Set([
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
 * - **Nothing goes before a test email has passed,** not even the mail that asks to confirm: `sendSwitch` says so.
 * - **The newest text wins.** It is read when the message is claimed, and whoever still waits for an older update of the same
 *   incident gets only the newest.
 */
export class DeliverySenderService implements ITickPart {
  readonly leaseName = LeaseName.mail;

  readonly configPart = StatusConfigPart.email;

  private isStopping = false;

  /** @param parts - what it works with. */
  constructor(private readonly parts: IDeliverySenderParts) {}

  /**
   * Lets the notices go whose time has come, and looks for anything to do. It is asked every second.
   *
   * @returns whether a run would do something.
   */
  async hasWork(): Promise<boolean> {
    const { leases, noticeRelease, outcomes, pauses, reader, sendSwitch } = this.parts;
    const page = await readPage(reader);
    if (page === null) return false;
    await noticeRelease.releaseDue(page.id);
    if (await outcomes.hasExpired(page.id)) return true;
    return !(await pauses.isPaused()) && (await sendSwitch.isOn()) && leases.hasWork(page.id);
  }

  /** Claims nothing more. A run that is under way ends once the messages on their way are noted, so that none goes twice. */
  stop(): void {
    this.isStopping = true;
  }

  /** Sends what is due, until nothing is, its time is over, or the provider takes nothing. Then the whole queue is paused. */
  async run(): Promise<void> {
    const { clock, leases, noticeRelease, outcomes, pauses, reader, sendSwitch } = this.parts;
    const page = await readPage(reader);
    if (page === null) return;
    const endsAtMs = clock.now().getTime() + deliveryRules.runMs;
    const run = { endsAtMs, isHalted: false, isReported: false };
    await outcomes.endExpired(page.id);
    let isMoreLeft = !(await pauses.isPaused()) && (await sendSwitch.isOn());
    while (isMoreLeft && this.mayGoOn(run)) {
      // Before each batch, so that an update made meanwhile takes the place of the one that is going out.
      await noticeRelease.releaseDue(page.id);
      const due = await leases.listDue(page.id);
      await leases.end(due.filter(({ ending }) => ending !== null));
      await this.sendBatch(
        due.filter(({ ending }) => ending === null),
        run,
      );
      await outcomes.finishNotices(page.id);
      isMoreLeft = due.length > 0;
    }
    await pauses.tellTeam();
  }

  /** Keeps nothing: the log and the team have it, and the next run looks at everything again. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }

  /** Sends a batch over all connections. When one fails, the others still note what they have sent. */
  private async sendBatch(batch: readonly IDueDelivery[], run: ISenderRun): Promise<void> {
    const rest = batch.values();
    const connections = Array.from({ length: mailRules.connectionCount }, () =>
      this.sendRest(rest, run).catch((error: unknown) => {
        run.isHalted = true;
        throw error;
      }),
    );
    const ends = await Promise.allSettled(connections);
    const failed = ends.find((end) => end.status === 'rejected');
    if (failed !== undefined) throw failed.reason;
  }

  /** Sends one message after the other from what is left of the batch. */
  private async sendRest(rest: IterableIterator<IDueDelivery>, run: ISenderRun): Promise<void> {
    for (const due of rest) {
      // The wait comes before the claim, so that a message is claimed for no longer than it takes to send.
      await this.parts.rate.waitForTurn();
      if (!(await this.parts.sendSwitch.isOn())) run.isHalted = true;
      if (!this.mayGoOn(run)) return;
      await this.sendOne(due, run);
    }
  }

  /** Sends one message if nobody else has it. */
  private async sendOne(due: IDueDelivery, run: ISenderRun): Promise<void> {
    const { clock, leases, mailer, mails, outcomes } = this.parts;
    const claimed = await leases.claim(due);
    if (claimed === null) return;
    const mail = await mails.write(claimed);
    if (mail === null) return outcomes.drop(claimed);
    // A machine that slept in between has lost the claim, or may lose it while the message is on its way.
    if (clock.now().getTime() + mailRules.sendLimitMs > claimed.leaseUntil) return;
    const outcome = await mailer.send(mail);
    await outcomes.note(claimed, outcome);
    run.isHalted ||= haltingVerdicts.has(outcome.verdict);
    if (outcome.verdict !== StatusMailVerdict.tryLater || run.isReported) return;
    run.isReported = true;
    this.parts.reportFailure(
      logLine`An email to the subscriber ${due.subscriberId} was not sent yet: ${outcome.reason ?? ''}`,
    );
  }

  private mayGoOn({ endsAtMs, isHalted }: ISenderRun): boolean {
    return !this.isStopping && !isHalted && this.parts.clock.now().getTime() < endsAtMs;
  }
}
