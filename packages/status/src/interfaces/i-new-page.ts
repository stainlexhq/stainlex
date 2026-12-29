/** What a new status page is made from (F50, design part 1 §0.1): the rest has a default and can change later. */
export interface INewPage {
  /** Its name. */
  name: string;
  /** Its IANA time zone. */
  timeZone: string;
  /** The names of its first components, in the page's order. */
  componentNames: readonly string[];
  /** A new secret, from the port that makes them: it keys the hashes of the subscribers' addresses. */
  suppressionKey: string;
}
