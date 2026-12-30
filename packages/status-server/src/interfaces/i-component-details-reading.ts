import type { IComponentFields } from '@stainlex/status';

import type { IComponentDetails } from './i-component-details.js';

/** What the server makes of a sent form with a component's details. */
export interface IComponentDetailsReading {
  /** The form as sent, to show it again. */
  details: IComponentDetails;
  /** The same as the page's own values. They count only while {@link errors} is empty. */
  fields: Omit<
    IComponentFields,
    'ownStatus' | 'isShownOnlyWhenDegraded' | 'isAutomatic' | 'isAutomaticTold'
  >;
  /** What is wrong, by the name of the field. */
  errors: ReadonlyMap<string, string>;
}
