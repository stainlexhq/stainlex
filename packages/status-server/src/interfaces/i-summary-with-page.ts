/** What another page's summary says of the page itself, before anything of it was checked. */
export interface IForeignPage {
  /** Its id. */
  id?: unknown;
  /** Its name. */
  name?: unknown;
}

/** The part of another page's summary that says which page it is. */
export interface ISummaryWithPage {
  /** The page. */
  page?: IForeignPage | null;
}

/** Which page a summary is of. */
export interface IPageIdentity {
  /** Its id; `null` when it does not say. */
  id: string | null;
  /** What it calls itself, in one line; `null` when it does not say. */
  name: string | null;
}
