/**
 * The outline of a collection's tree that push's collection-level change test compares (design 2, §6): each item's
 * ID and name, and a folder's children. A request's content is compared per request, and a folder's scripts and
 * description are the team's, so neither is part of it.
 */
export interface IPostmanItemOutline {
  /** The item's ID. */
  id?: string;
  /** The item's name. */
  name?: string;
  /** A folder's children; absent on a request. */
  item?: IPostmanItemOutline[];
}
