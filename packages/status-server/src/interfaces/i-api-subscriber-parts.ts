import type { IStatusContentServices } from '@stainlex/status';

import type { ApiListService } from '../services/api-list.service.js';
import type { SubscriberInviteService } from '../services/subscriber-invite.service.js';
import type { ISubscriberHostTools } from './i-subscriber-host-tools.js';

/** What the API's calls for subscribers work with (F50, task 1795). */
export interface IApiSubscriberParts extends Pick<ISubscriberHostTools, 'changes' | 'lists'> {
  /** Knows the components. */
  content: Pick<IStatusContentServices, 'components'>;
  /** Reads which part of a list a call wants. */
  ranges: ApiListService;
  /** Adds somebody, who is asked to confirm. */
  invites: SubscriberInviteService;
}
