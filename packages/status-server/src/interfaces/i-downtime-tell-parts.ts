import type { IDowntimeClock } from './i-downtime-clock.js';
import type { DeliveryCountService } from '../services/delivery-count.service.js';
import type { DowntimeTellService } from '../services/downtime-tell.service.js';
import type { MailTroubleNoteService } from '../services/mail-trouble-note.service.js';
import type { TellChoiceService } from '../services/tell-choice.service.js';

/** What the screens of a downtime know besides the downtime: what happens by itself, and who is told. */
export interface IDowntimeTellParts {
  /** What happens by itself. */
  downtimeClock: IDowntimeClock;
  /** Knows how many people there are, and decides whether they are told. */
  tells: TellChoiceService;
  /** Says whom the buttons tell, and when people hear. */
  downtimeTells: DowntimeTellService;
  /** Tells what became of telling them. */
  deliveryCounts: DeliveryCountService;
  /** Says that people do not get their emails. */
  mailTroubles: MailTroubleNoteService;
}
