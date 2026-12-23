import type { ISecuritySchemeModel } from '@stainlex/sdk-model';

import type { IPostmanAuth } from './i-postman-auth.js';
import type { IPostmanAuthVariable } from './i-postman-auth-variable.js';

/** What setting each request's auth reads once the collection's auth is set (F49, design 2 §4.2). */
export interface IPostmanAuthScope {
  /** The collection's auth: the first credential scheme's, else the converter's kept one, else `null`. */
  collectionAuth: IPostmanAuth | null;
  /** The client's first credential scheme, whose auth the collection carries, or `null` when no option binds one. */
  collectionScheme: ISecuritySchemeModel | null;
  /** The schemes a client option supplies, in the order the options first name them. */
  schemes: readonly ISecuritySchemeModel[];
  /** Every auth variable. */
  variables: readonly IPostmanAuthVariable[];
}
