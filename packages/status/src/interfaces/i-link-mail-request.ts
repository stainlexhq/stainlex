import type { NoticeKind } from '../enums/notice-kind.enum.js';
import type { IMailPage } from './i-mail-page.js';
import type { ISubscriber } from './i-subscriber.js';

/** What to send a person who has to open a link of their own: to confirm, or to reach their subscription (F50, task 1792). */
export interface ILinkMailRequest extends Pick<ISubscriber, 'address' | 'linkToken'> {
  /** Which of the two. */
  kind: NoticeKind.confirm | NoticeKind.manage;
  /** The page. */
  page: IMailPage;
}
