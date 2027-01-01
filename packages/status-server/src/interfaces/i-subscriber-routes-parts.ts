import type { AskForLinkService } from '../services/ask-for-link.service.js';
import type { ConfirmPageService } from '../services/confirm-page.service.js';
import type { LeaveService } from '../services/leave.service.js';
import type { LinkMailService } from '../services/link-mail.service.js';
import type { ManagePageService } from '../services/manage-page.service.js';
import type { SendSwitchService } from '../services/send-switch.service.js';
import type { SignUpLimitService } from '../services/sign-up-limit.service.js';
import type { SignUpService } from '../services/sign-up.service.js';
import type { SubscriberPageService } from '../services/subscriber-page.service.js';
import type { IRequestRate } from './i-request-rate.js';
import type { ISubscriberHandlerOptions } from './i-subscriber-handler-options.js';

/** What the routes of the subscriber port work with. */
export interface ISubscriberRoutesParts extends Pick<
  ISubscriberHandlerOptions,
  'publicUrl' | 'runAfterAnswer'
> {
  /** Says whether a mail that is asked for now would go out; `null` when none can be sent at all. */
  sendSwitch: Pick<SendSwitchService, 'isOn'> | null;
  /** Takes the wish for emails. */
  signUps: SignUpService;
  /** Pauses sign-up when there are too many. */
  limits: SignUpLimitService;
  /** How many may sign up in a day, as `toSignUpDayRate` says. */
  signUpDayRate: IRequestRate;
  /** The page behind the link that confirms it. */
  confirmPages: ConfirmPageService;
  /** The way out. */
  leaving: LeaveService;
  /** A subscriber's own page. */
  managePages: ManagePageService;
  /** The pages around asking for the link to it. */
  linkQuestions: AskForLinkService;
  /** Sends that link. */
  linkMails: LinkMailService;
  /** Draws the other pages. */
  pages: SubscriberPageService;
}
