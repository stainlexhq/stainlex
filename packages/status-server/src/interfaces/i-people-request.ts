import type { IContentRequest } from '@stainlex/status';

import type { IPeopleView } from './i-people-view.js';

/** A sent form of the screen "People and keys", with all that its action needs. */
export interface IPeopleRequest {
  /** The form as sent. */
  form: FormData;
  /** What the screen showed when it arrived. */
  view: IPeopleView;
  /** Who asks for the change, with its id. */
  request: IContentRequest;
}
