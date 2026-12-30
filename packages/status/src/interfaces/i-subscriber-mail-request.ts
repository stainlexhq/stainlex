import type { IEventMailRequest } from './i-event-mail-request.js';
import type { ILinkMailRequest } from './i-link-mail-request.js';
import type { ITestMailRequest } from './i-test-mail-request.js';

/** Anything that `SubscriberMailService` makes a mail of: the notices that have words of their own, by their `kind`. */
export type ISubscriberMailRequest = IEventMailRequest | ILinkMailRequest | ITestMailRequest;
