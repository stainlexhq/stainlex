import type { NoticeKind } from '../enums/notice-kind.enum.js';
import type { IMailPage } from './i-mail-page.js';
import type { IMailSubscriber } from './i-mail-subscriber.js';
import type { ISiteEvent } from './i-site-event.js';
import type { ISiteEventUpdate } from './i-site-event-update.js';

/** What to tell one subscriber of an incident or of planned downtime (F50, task 1792). */
export interface IEventMailRequest {
  /** What the notice says: an update, or the reminder before downtime starts. */
  kind: NoticeKind.update | NoticeKind.reminder;
  /** The page. */
  page: IMailPage;
  /** The event, with its updates newest first. */
  event: ISiteEvent;
  /**
   * The update to tell, one of `event.updates`: those after it are shown below as earlier ones. When two updates are saved while the
   * first is still going out, this is the second, so the person gets the whole of it in one mail.
   */
  update: ISiteEventUpdate;
  /** Who gets it. */
  subscriber: IMailSubscriber;
}
