import type { IPostmanCollection } from './i-postman-collection.js';

/**
 * The collection shaped like the SDK, with the counts `generate`'s summary prints (F49 design §3.3).
 *
 * @remarks
 * The endpoints not in the SDK are the pairing's `requestsNotInSdk`, not a count of this tree.
 */
export interface IPostmanAssembly {
  /** The collection: one folder per resource with a request, nested, then the client's methods at the root. */
  collection: IPostmanCollection;
  /** The requests written, counted in the built tree: one per endpoint an SDK method is bound to. */
  requestCount: number;
  /** The folders written, nested ones included. */
  folderCount: number;
}
