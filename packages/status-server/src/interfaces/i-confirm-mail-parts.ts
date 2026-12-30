import type { IStatusMailer, IStatusStore, LogLine } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

/** What the mails that ask to confirm are sent with (F50, design part 2 §10.1). */
export interface IConfirmMailParts {
  /** The store of the open status database. */
  store: IStatusStore;
  /** The only source of now. */
  clock: IClock;
  /** Sends one message. */
  mailer: IStatusMailer;
  /** `subscriberUrl` of `status.yml`, where the links lead. */
  subscriberUrl: string;
  /** Told, in one line without an address, of a mail that was not sent. */
  reportFailure: (line: LogLine) => void;
}
