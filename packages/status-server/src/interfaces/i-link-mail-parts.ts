import type { IStatusStore, LogLine } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { SignUpLimitService } from '../services/sign-up-limit.service.js';

/** What the mails with a person's own link are queued with (F50, design part 2 §10.1). */
export interface ILinkMailParts {
  /** The store of the open status database. */
  store: IStatusStore;
  /** The only source of now. */
  clock: IClock;
  /** Makes the ids. */
  random: IRandom;
  /** Says whether an address may get one more. */
  limits: Pick<SignUpLimitService, 'hasRoomForMail'>;
  /** Told, in one line without an address, of a mail that could not be queued. */
  reportFailure: (line: LogLine) => void;
}
