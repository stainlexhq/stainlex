import type { ImportItemKind } from '../enums/import-item-kind.enum.js';

/** How a list of Statuspage's API gives its pages. */
export interface IStatuspagePaging {
  /** The parameter with the number of rows; a list ignores the name of the others. */
  sizeName: 'limit' | 'per_page';
  /** The number of the first page. */
  firstPage: 0 | 1;
}

/** One thing that is read of an account (F50, design part 3 §13). */
export interface IStatuspageList {
  /** What its rows are. */
  kind: ImportItemKind;
  /** Where it is, below the address of the page. */
  path: string;
  /** How it gives its pages; `null` for a single object. */
  paging: IStatuspagePaging | null;
}
