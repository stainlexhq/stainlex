/** What the guarded fetch is to read, and how much it may take (F50, design of the hub §H4.2). */
export interface IGuardedRequest {
  /** The whole address, `https://` included. */
  address: string;
  /**
   * The most bytes of the answer, which hold for it packed and unpacked. That much memory is taken for as long as it is
   * read.
   */
  maxBytes: number;
  /** How long it may take in all: the DNS, the redirects and the whole answer. */
  timeoutMs: number;
  /** The entity tag of the last answer, sent as `If-None-Match`, so that an answer without news is 304 and empty. */
  entityTag?: string | undefined;
}
