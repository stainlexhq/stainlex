/**
 * What an address that a person typed answered (F50, design of the hub §H4.2).
 *
 * @remarks
 * Everything in it was written by somebody else: it is read, and never shown or logged as it is.
 */
export interface IGuardedAnswer {
  /** The address that answered, at the end of the redirects. */
  address: string;
  /** The HTTP status, such as 200, 304 or 503. */
  status: number;
  /** The `ETag` header, for the next request; `null` without one. */
  entityTag: string | null;
  /** The `Retry-After` header as it came, seconds or a date; `null` without one. */
  retryAfter: string | null;
  /** The body, unpacked. */
  body: Uint8Array;
}
