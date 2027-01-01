import type { NoticeKind } from '../enums/notice-kind.enum.js';
import type { ILinkMailRequest } from './i-link-mail-request.js';

/** The test email that an owner has sent to a mailbox of their own (F50, task 1793). */
export interface ITestMailRequest extends Omit<ILinkMailRequest, 'kind'> {
  /** What tells it from the others. */
  kind: NoticeKind.welcomeTest;
  /** The screen of the admin where its headers are pasted. */
  screenUrl: string;
}
