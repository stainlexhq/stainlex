import type { JsonValue } from '@stainlex/config';

import type { IPostmanAuth } from './i-postman-auth.js';
import type { IPostmanEvent } from './i-postman-event.js';
import type { IPostmanRequestItem } from './i-postman-request-item.js';
import type { IPostmanVariable } from './i-postman-variable.js';

/** One entry of a collection's or folder's `item` list: a folder or a request. */
export type TPostmanItem = IPostmanFolder | IPostmanRequestItem;

/** An item that groups other items (v2.1 schema, `item` with an `item` list). */
export interface IPostmanFolder {
  /** The folder's ID. */
  id?: string;
  /** The folder's name. */
  name?: string;
  /** The description: a plain string or a `{ content, type }` object. */
  description?: JsonValue;
  /** Variables scoped to the folder. */
  variable?: IPostmanVariable[];
  /** The folder's scripts. */
  event?: IPostmanEvent[];
  /** The folder's items, in order. */
  item: TPostmanItem[];
  /** The auth its requests inherit. */
  auth?: IPostmanAuth | null;
  /** Overrides of how its requests are sent. */
  protocolProfileBehavior?: JsonValue;
}
