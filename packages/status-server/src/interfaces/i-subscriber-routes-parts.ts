import type { ConfirmPageService } from '../services/confirm-page.service.js';
import type { SignUpService } from '../services/sign-up.service.js';
import type { SubscriberPageService } from '../services/subscriber-page.service.js';
import type { ISubscriberHandlerOptions } from './i-subscriber-handler-options.js';

/** What the routes of the subscriber port work with. */
export interface ISubscriberRoutesParts extends Pick<
  ISubscriberHandlerOptions,
  'publicUrl' | 'runAfterAnswer'
> {
  /** Takes the wish for emails. */
  signUps: SignUpService;
  /** The page behind the link that confirms it. */
  confirmPages: ConfirmPageService;
  /** Draws the other pages. */
  pages: SubscriberPageService;
}
