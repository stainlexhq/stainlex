import {
  type IStatusMailOutcome,
  NoticeKind,
  type PageFields,
  StatusMailVerdict,
  SubscriberChannel,
  toLeaveHeaders,
} from '@stainlex/status';

import type { MailHeaderFault } from '../enums/mail-header-fault.enum.js';
import type { ISentMailTest } from '../interfaces/i-mail-test-state.js';
import type { ITestEmailParts } from '../interfaces/i-test-email-parts.js';
import { MailHeaderCheckService } from './mail-header-check.service.js';
import { toMailPage } from './mail-page.function.js';
import { toSenderAddress } from './mail-sender.function.js';

/** How long somebody waits for the provider's answer: less than a request may take in all. */
const answerLimitMs = 15_000;

/** The answers after which the email is on its way, or may be. */
const sentVerdicts: ReadonlySet<StatusMailVerdict> = new Set([
  StatusMailVerdict.accepted,
  StatusMailVerdict.uncertain,
]);

/**
 * Sends the test email, and switches the mail to subscribers on once the headers of the one that arrived are right (F50,
 * design part 2 §10.2).
 */
export class TestEmailService {
  private readonly checks = new MailHeaderCheckService();

  /** @param parts - what it works with. */
  constructor(private readonly parts: ITestEmailParts) {}

  /**
   * Sends a test email. It takes the place of the one before, which cannot pass any more.
   *
   * @param address - the mailbox of the person who asks.
   * @param page - the page as it is now.
   * @returns what the provider said. While it says nothing, the email counts as on its way.
   */
  async send(
    address: string,
    page: Pick<PageFields, 'accentColour' | 'name' | 'timeZone' | 'logoKey' | 'darkLogoKey'>,
  ): Promise<IStatusMailOutcome> {
    const { addresses, clock, mailer, mails, screenUrl, secretSource, sendSwitch, store } =
      this.parts;
    const token = secretSource.createSecret();
    // Kept first: an email that arrives and that nobody knows could never pass.
    await store.outsideWrites.write([
      {
        sql: `INSERT INTO mailTest (channel, token, address, sender, sentAt) VALUES (?1, ?2, ?3, ?4, ?5)
  ON CONFLICT (channel) DO UPDATE SET token = excluded.token, address = excluded.address, sender = excluded.sender,
    sentAt = excluded.sentAt`,
        values: [
          ...[SubscriberChannel.email, token, address, sendSwitch.mailSender],
          clock.now().getTime(),
        ],
      },
    ]);
    const mail = mails.compose({
      ...{ address, kind: NoticeKind.welcomeTest, linkToken: token, screenUrl },
      page: toMailPage(page, addresses),
    });
    const outcome = await withinAnswerLimit(mailer.send(mail));
    if (!sentVerdicts.has(outcome.verdict)) await this.forget(token);
    return outcome;
  }

  /**
   * Checks the headers of the email that arrived. When nothing is wrong, mail to subscribers goes out from now on.
   *
   * @param test - the test that waits.
   * @param pasted - what the person copied from their mail program. It is not kept.
   * @returns what is wrong; nothing once the test has passed. A test that fails switches nothing off.
   */
  async check({ token }: ISentMailTest, pasted: string): Promise<MailHeaderFault[]> {
    const { addresses, clock, email, store } = this.parts;
    const faults = this.checks.findFaults(pasted, {
      senderAddress: toSenderAddress(email.from),
      leaveAddress: toLeaveHeaders(addresses.subscriberUrl, token)['List-Unsubscribe'],
    });
    if (faults.length > 0) return faults;
    await store.outsideWrites.write([
      {
        sql: `UPDATE mailTest SET passedSender = sender, passedAt = ?3, token = NULL, address = NULL, sentAt = NULL
  WHERE channel = ?1 AND token = ?2`,
        values: [SubscriberChannel.email, token, clock.now().getTime()],
      },
    ]);
    return [];
  }

  /** Forgets a test email that never left. */
  private async forget(token: string): Promise<void> {
    await this.parts.store.outsideWrites.write([
      {
        sql: 'UPDATE mailTest SET token = NULL, address = NULL, sentAt = NULL WHERE channel = ?1 AND token = ?2',
        values: [SubscriberChannel.email, token],
      },
    ]);
  }
}

/** @returns the outcome, or, when the provider takes too long, that nobody knows. */
async function withinAnswerLimit(
  sending: Promise<IStatusMailOutcome>,
): Promise<IStatusMailOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<IStatusMailOutcome>((resolve) => {
    const outcome = { verdict: StatusMailVerdict.uncertain, reason: null };
    timer = setTimeout(() => resolve(outcome), answerLimitMs);
  });
  try {
    return await Promise.race([sending, limit]);
  } finally {
    clearTimeout(timer);
  }
}
