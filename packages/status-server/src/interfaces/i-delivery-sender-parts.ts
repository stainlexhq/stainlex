import type { IStatusMailer, IStatusReader, LogLine, NoticeReleaseService } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { DeliveryHoldService } from '../services/delivery-hold.service.js';
import type { DeliveryLeaseService } from '../services/delivery-lease.service.js';
import type { DeliveryMailService } from '../services/delivery-mail.service.js';
import type { DeliveryOutcomeService } from '../services/delivery-outcome.service.js';
import type { DeliveryRateService } from '../services/delivery-rate.service.js';
import type { DeliverySweepService } from '../services/delivery-sweep.service.js';
import type { MailPauseService } from '../services/mail-pause.service.js';
import type { MailTroubleService } from '../services/mail-trouble.service.js';
import type { SendSwitchService } from '../services/send-switch.service.js';

/** What the sender works with (F50, design part 2 §10.2). */
export interface IDeliverySenderParts {
  /** Finds the page. */
  reader: IStatusReader;
  /** The only source of now. */
  clock: IClock;
  /** Makes the deliveries of the notices whose time has come. */
  noticeRelease: Pick<NoticeReleaseService, 'releaseDue'>;
  /** Says what is held since the start. */
  holds: DeliveryHoldService;
  /** Keeps out of the way what is not to be sent. */
  sweeps: DeliverySweepService;
  /** Finds messages, and claims them one by one. */
  leases: DeliveryLeaseService;
  /** Keeps to the number of messages in a second. */
  rate: Pick<DeliveryRateService, 'waitForTurn'>;
  /** Waits a second, before the queue is looked at again while messages are on their way. */
  pause: () => Promise<void>;
  /** Writes the messages. */
  mails: DeliveryMailService;
  /** Sends one message. */
  mailer: IStatusMailer;
  /** Notes what became of them. */
  outcomes: DeliveryOutcomeService;
  /** Stops the queue while nothing can go out. */
  pauses: Pick<MailPauseService, 'isPaused' | 'isInDoubt'>;
  /** Tells the team what is wrong. */
  troubles: Pick<MailTroubleService, 'hasNoted' | 'tellTeam'>;
  /** Says whether a test email has passed. Until then nothing goes out. */
  sendSwitch: Pick<SendSwitchService, 'isOn'>;
  /** Told, in one line without an address, of a message that was not sent. */
  reportFailure: (line: LogLine) => void;
}
