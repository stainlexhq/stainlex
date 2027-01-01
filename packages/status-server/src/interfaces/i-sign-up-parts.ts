import type { IStatusStore, LogLine } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { ISecretSource } from '../ports/secret-source.port.js';
import type { LinkMailService } from '../services/link-mail.service.js';
import type { SubscriberChoiceService } from '../services/subscriber-choice.service.js';

/** What the sign-up for emails works with (F50, design part 2 §10.1). */
export interface ISignUpParts {
  /** The store of the open status database. */
  store: IStatusStore;
  /** The only source of now. */
  clock: IClock;
  /** Makes the ids. */
  random: IRandom;
  /** Makes the token of the person's own links. */
  secretSource: ISecretSource;
  /** Reads the choice of components. */
  choices: SubscriberChoiceService;
  /** Writes the mail with the person's own link. */
  linkMails: LinkMailService;
  /** `publicUrl` of `status.yml`: the page with the form. */
  publicUrl: string;
  /** Told, in one line without an address, of a sign-up that could not be kept. */
  reportFailure: (line: LogLine) => void;
}
