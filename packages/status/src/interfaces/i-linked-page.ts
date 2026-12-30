import type { ILinkedPageFields } from './i-linked-page-fields.js';

/** One line of the list of other status pages (F50, hub design H3.1, table `linkedPage`). */
export interface ILinkedPage extends ILinkedPageFields {
  /** Its id, 12 characters as every id. */
  id: string;
  /** Its place in the whole list; a group stands where its first line stands. */
  position: number;
  /** When it was added, in milliseconds since 1970. */
  createdAt: number;
  /** When its own fields were last changed. */
  updatedAt: number;
}
