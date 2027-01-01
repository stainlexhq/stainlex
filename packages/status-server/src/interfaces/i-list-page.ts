/** Which page of a list something is. */
export interface IListPlace {
  /** The address of the list, without the number of the page. */
  list: string;
  /** The number of the page. */
  page: number;
}

/** One page of a list that came, by what tells it from the others. */
export interface IListPage extends IListPlace {
  /** The sorted ids of its rows, as JSON. */
  ids: string;
}
