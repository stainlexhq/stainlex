import { type IStatusEmailConfig, type IStatusReader, SubscriberChannel } from '@stainlex/status';

import type { IMailTestState, ISentMailTest } from '../interfaces/i-mail-test-state.js';
import { toMailSender } from './mail-sender.function.js';

/** The row of `mailTest`. */
interface IMailTestRow {
  token: string | null;
  address: string | null;
  sender: string | null;
  sentAt: number | null;
  passedSender: string | null;
  passedAt: number | null;
}

/** @returns the test that waits; `null` when there is none, or it came from another sender than now. */
function toWaiting(row: IMailTestRow | undefined, mailSender: string): ISentMailTest | null {
  if (row?.sender !== mailSender) return null;
  const { address, sentAt, token } = row;
  return token === null || address === null || sentAt === null ? null : { token, address, sentAt };
}

/**
 * Says whether subscribers may be sent anything: only once a test email has shown that people can leave with one click (F50,
 * design part 2 §10.2). **Whoever sends to subscribers, or says that they will be told, asks here.**
 *
 * @remarks
 * A test is about one address and one mail server. After a change of either in `status.yml` the switch is off again, because
 * nothing shows yet that the new one signs the headers.
 */
export class SendSwitchService {
  /** The sender that mail goes out from now. */
  readonly mailSender: string;

  /**
   * @param reader - reads the database.
   * @param email - the `email` part of `status.yml`.
   */
  constructor(
    private readonly reader: IStatusReader,
    email: Pick<IStatusEmailConfig, 'from' | 'smtpUrl'>,
  ) {
    this.mailSender = toMailSender(email);
  }

  /** @returns whether mail to subscribers may go out. */
  async isOn(): Promise<boolean> {
    return (await this.readState()).passedAt !== null;
  }

  /** @returns what is known of the test emails. */
  async readState(): Promise<IMailTestState> {
    const [row] = await this.reader.readAll<IMailTestRow>({
      sql: 'SELECT token, address, sender, sentAt, passedSender, passedAt FROM mailTest WHERE channel = ?1',
      values: [SubscriberChannel.email],
    });
    const isProved = row?.passedSender === this.mailSender;
    return {
      passedAt: isProved ? row.passedAt : null,
      waiting: toWaiting(row, this.mailSender),
    };
  }
}
