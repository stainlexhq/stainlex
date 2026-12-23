import type { JsonValue } from '@stainlex/config';

import type { IPostmanEvent } from './i-postman-event.js';
import type { IPostmanRequest } from './i-postman-request.js';
import type { IPostmanResponse } from './i-postman-response.js';
import type { IPostmanVariable } from './i-postman-variable.js';

/** An item that is one request, with its saved responses (v2.1 schema, `item` with a `request`). */
export interface IPostmanRequestItem {
  /** The item's ID. */
  id?: string;
  /** The item's name. */
  name?: string;
  /** The description: a plain string or a `{ content, type }` object. */
  description?: JsonValue;
  /** Variables scoped to the item. */
  variable?: IPostmanVariable[];
  /** The item's scripts. */
  event?: IPostmanEvent[];
  /** The request. */
  request: IPostmanRequest | string;
  /** The saved examples. */
  response?: IPostmanResponse[];
  /** Overrides of how the request is sent. */
  protocolProfileBehavior?: JsonValue;
}
