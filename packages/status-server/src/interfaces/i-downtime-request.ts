import type { IDowntime } from '@stainlex/status';

import type { IDowntimeScreenView } from './i-downtime-screen-view.js';

/** A form that was sent from the screen of one downtime. */
export interface IDowntimeRequest {
  /** The form. */
  form: FormData;
  /** Who sent it, and the page as it is now. */
  view: IDowntimeScreenView;
  /** The downtime as it is now. */
  downtime: IDowntime;
}
