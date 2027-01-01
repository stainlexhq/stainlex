/** What a person can set on one line of the list of other status pages (F50, hub design H3.1). */
export interface ILinkedPageFields {
  /** What the page shows for it: the team's own word, never the other page's. */
  name: string;
  /** Where readers go and what is read: `https://` and a host, nothing after it. */
  url: string;
  /** A word above the lines that share it; `null` for a line without a group. */
  groupName: string | null;
  /** Whether its state is read and shown; `false` makes it a link without a state. */
  isRead: boolean;
  /** The key of the logo the team uploaded for it; `null` for none. */
  logoKey: string | null;
}
