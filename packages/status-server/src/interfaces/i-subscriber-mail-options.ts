import type { IStatusEmailConfig, IStatusMailer } from '@stainlex/status';

/** What the emails to subscribers go out with (F50, design part 2 §10.2). */
export interface ISubscriberMailOptions extends Pick<
  IStatusEmailConfig,
  'perDay' | 'perSecond' | 'from' | 'smtpUrl'
> {
  /** Sends one message. */
  mailer: IStatusMailer;
  /** `subscriberUrl` of `status.yml`, where the links lead. */
  subscriberUrl: string;
}
