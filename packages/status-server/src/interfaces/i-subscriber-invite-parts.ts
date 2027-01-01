import type { IStatusStore } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { ISecretSource } from '../ports/secret-source.port.js';
import type { LinkMailService } from '../services/link-mail.service.js';
import type { SendSwitchService } from '../services/send-switch.service.js';
import type { SignUpLimitService } from '../services/sign-up-limit.service.js';

/** What adds a subscriber for a key of the API (F50, task 1795). */
export interface ISubscriberInviteParts {
  /** The store of the open status database. */
  store: IStatusStore;
  /** The only source of now. */
  clock: IClock;
  /** Makes the ids. */
  random: IRandom;
  /** Makes the token of the person's own links. */
  secretSource: ISecretSource;
  /** Looks the address up, and writes the mail that asks. */
  linkMails: LinkMailService;
  /** Counts whom the API asks, for the whole page. */
  limits: Pick<SignUpLimitService, 'countInvite'>;
  /** Knows whether mail goes out; `null` while `status.yml` lets nobody sign up for emails. */
  sendSwitch: Pick<SendSwitchService, 'isOn'> | null;
}
