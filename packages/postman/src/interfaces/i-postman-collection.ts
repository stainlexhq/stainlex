import type { JsonValue } from '@stainlex/config';

import type { IPostmanAuth } from './i-postman-auth.js';
import type { IPostmanEvent } from './i-postman-event.js';
import type { IPostmanInfo } from './i-postman-info.js';
import type { TPostmanItem } from './i-postman-folder.js';
import type { IPostmanVariable } from './i-postman-variable.js';

/**
 * A Postman collection in the v2.1 format (the `*.postman_collection.json` file `generate` writes and `push`
 * uploads).
 */
export interface IPostmanCollection {
  /** The collection's identity and format. */
  info: IPostmanInfo;
  /** The folders and requests, in order. */
  item: TPostmanItem[];
  /** The collection's scripts. */
  event?: IPostmanEvent[];
  /** The collection's variables. */
  variable?: IPostmanVariable[];
  /** The auth every request inherits unless it sets its own. */
  auth?: IPostmanAuth | null;
  /** Overrides of how requests are sent. */
  protocolProfileBehavior?: JsonValue;
}
