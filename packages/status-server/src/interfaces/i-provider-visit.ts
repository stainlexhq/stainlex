/** What sends a browser off to a provider (F50, design part 2 §9.2). */
export interface IProviderVisit {
  /** The provider's address, with the attempt in its query. */
  address: string;
  /** The value of the header `Set-Cookie` that ties the attempt to this browser. */
  cookie: string;
}
