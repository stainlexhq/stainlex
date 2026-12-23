import type { TPostmanItem } from '../interfaces/i-postman-folder.js';
import type { IPostmanRequestItem } from '../interfaces/i-postman-request-item.js';

/**
 * Lists the request items in a tree of items, depth first.
 *
 * @param items - a collection's or folder's items.
 * @returns every request under them, folders flattened, in order.
 */
export function listRequestItems(items: readonly TPostmanItem[]): IPostmanRequestItem[] {
  return items.flatMap((item) => ('item' in item ? listRequestItems(item.item) : [item]));
}
