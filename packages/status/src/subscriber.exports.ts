/**
 * The subscribers' part of `@stainlex/status`'s public surface (F50, design part 2 §10), re-exported whole by `index.ts`: who
 * is told, what, and what became of it.
 */
export { DeliveryState } from './enums/delivery-state.enum.js';
export { NoticeKind } from './enums/notice-kind.enum.js';
export { NoticeSubjectKind } from './enums/notice-subject-kind.enum.js';
export { SubscriberChannel } from './enums/subscriber-channel.enum.js';
export { SubscriberState } from './enums/subscriber-state.enum.js';
export { countedDeliveriesSql } from './constants/counted-deliveries.constant.js';
export { isFromBeforeEndSql } from './constants/ended-incident.constant.js';
export { newsOrderSql } from './constants/news-order.constant.js';
export { retentionRules } from './constants/retention-rules.constant.js';
export { mailRules } from './constants/mail-rules.constant.js';
export { SuppressionReason } from './enums/suppression-reason.enum.js';
export { signUpStyle } from './constants/sign-up-style.constant.js';
export { signUpFormParts } from './constants/sign-up-form-parts.constant.js';
export type { IDelivery } from './interfaces/i-delivery.js';
export type { ILeaveHeaders } from './interfaces/i-leave-headers.js';
export type { INotice, NoticeCounts } from './interfaces/i-notice.js';
export type { ISubscriber, ISubscriberConsent } from './interfaces/i-subscriber.js';
export type { ISubscriberChoice } from './interfaces/i-subscriber-choice.js';
export { hashSubscriberAddress, hashWithPageKey } from './services/address-hash.function.js';
export { labelComponents } from './services/component-labels.function.js';
export { toLeaveHeaders } from './services/leave-headers.function.js';
export { renderChoices } from './services/sign-up-choices.function.js';
export type { NoticeReleaseService } from './services/notice-release.service.js';
export { toNoticeClosing } from './services/notice-closing.function.js';
export { toSubscriberDeletion } from './services/subscriber-deletion.function.js';
export { SuppressionService } from './services/suppression.service.js';
export { mailWords } from './constants/mail-words.constant.js';
export { MailHtmlService } from './services/mail-html.service.js';
export type { ISignUpSettings } from './interfaces/i-sign-up-settings.js';
export { toMailSender, toPlainAddress, toSignUpSettings } from './services/mail-sender.function.js';
export { MailTextService } from './services/mail-text.service.js';
export { SubscriberMailService } from './services/subscriber-mail.service.js';
export type { IEventMailRequest } from './interfaces/i-event-mail-request.js';
export type { ILinkMailRequest } from './interfaces/i-link-mail-request.js';
export type { IMailPage } from './interfaces/i-mail-page.js';
export type { IMailSubscriber } from './interfaces/i-mail-subscriber.js';
export type { ITestMailRequest } from './interfaces/i-test-mail-request.js';
export type { ISubscriberMailRequest } from './interfaces/i-subscriber-mail-request.js';
export { toServiceName } from './services/page-name.function.js';
