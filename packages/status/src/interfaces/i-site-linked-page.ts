import type { ILinkedPageShown } from './i-linked-page-shown.js';

/** One line of the page's list of other status pages, as everybody may read it (F50, hub design H3.2). */
export interface ISiteLinkedPage extends ILinkedPageShown {
  /** Its id. */
  id: string;
  /** The team's own name for it. */
  name: string;
  /** Where readers go: `https://` and a host. */
  url: string;
  /** The word above the lines that share it; `null` for a line without a group. */
  groupName: string | null;
  /** Its place in the whole list. */
  position: number;
  /** The key of its logo's file in the store; `null` without one. */
  logoKey: string | null;
  /** When it was added, in milliseconds since 1970. */
  createdAtMs: number;
  /** When its own fields were last changed. */
  updatedAtMs: number;
}
