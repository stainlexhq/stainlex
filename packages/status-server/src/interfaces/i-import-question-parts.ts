import type { IStatusStore } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { MailPauseService } from '../services/mail-pause.service.js';
import type { SendSwitchService } from '../services/send-switch.service.js';

/** What asks the people of an imported list whether they want status updates. */
export interface IImportQuestionParts {
  store: Pick<IStatusStore, 'reader' | 'outsideWrites'>;
  /** Knows whether mail goes out at all. */
  sendSwitch: Pick<SendSwitchService, 'isOn'>;
  /** Knows whether the provider takes mail now. */
  pauses: Pick<MailPauseService, 'isPaused'>;
  /** The only source of now. */
  clock: IClock;
  /** For the ids of the mails. */
  random: IRandom;
}
