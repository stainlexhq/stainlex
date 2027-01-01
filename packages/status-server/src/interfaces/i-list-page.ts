/** One page of a list that came, by what tells it from the others. */
export interface IListPage {
  /** The address of the list, without the number of the page. */
  list: string;
  /** Which page it is. */
  page: string;
  /** The ids of its rows. */
  ids: string;
}
