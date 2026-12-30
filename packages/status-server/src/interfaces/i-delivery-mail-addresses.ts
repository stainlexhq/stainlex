import type { IPublishSettings } from '@stainlex/status';

import type { ISubscriberMailOptions } from './i-subscriber-mail-options.js';

/** Where the links of an email to a subscriber lead (F50, design part 2 §10.2). */
export interface IDeliveryMailAddresses
  extends Pick<IPublishSettings, 'publicUrl'>, Pick<ISubscriberMailOptions, 'subscriberUrl'> {}
