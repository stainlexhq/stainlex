import type { IPostmanCollection } from './i-postman-collection.js';
import type { IPostmanInfo } from './i-postman-info.js';

/** The body of `PUT /collections/{uid}` and `POST /collections` as the fake Postman API reads it (spec support). */
export interface IFakePostmanCollectionBody {
  /** The collection in the v2.1 format; a client may send a null `info`, which the fake rejects. */
  collection?: Omit<IPostmanCollection, 'info'> & { info: IPostmanInfo | null };
}
