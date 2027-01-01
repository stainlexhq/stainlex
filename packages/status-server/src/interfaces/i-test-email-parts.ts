import type {
  IStatusEmailConfig,
  IStatusMailer,
  IStatusStore,
  SubscriberMailService,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { ISecretSource } from '../ports/secret-source.port.js';
import type { SendSwitchService } from '../services/send-switch.service.js';
import type { IDeliveryMailAddresses } from './i-delivery-mail-addresses.js';

/** What the test email works with (F50, task 1793). */
export interface ITestEmailParts {
  /** Remembers the test. */
  store: Pick<IStatusStore, 'outsideWrites'>;
  /** The only source of now. */
  clock: IClock;
  /** Makes the secret by which the email is known again. */
  secretSource: ISecretSource;
  /** Reads what is remembered. */
  sendSwitch: SendSwitchService;
  /** Writes the email as subscribers get theirs. */
  mails: SubscriberMailService;
  /** Sends it. */
  mailer: IStatusMailer;
  /** Who it is from. */
  email: Pick<IStatusEmailConfig, 'from'>;
  /** The page, and where the links of a person lead. */
  addresses: IDeliveryMailAddresses;
  /** Where the headers are pasted: the address of the screen. */
  screenUrl: string;
}
