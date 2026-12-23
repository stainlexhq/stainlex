/** One request the `PostmanApiClient` sends (F49 task 1410). */
export interface IPostmanApiRequest {
  /** The HTTP method, upper case. */
  method: 'GET' | 'PUT' | 'POST';
  /** The path below the base URL, with its query, such as `/collections/123-abc`. */
  route: string;
  /** The collection UID the route names, so a not-found answer is `Postman/CollectionNotFound`; `null` for a create. */
  collectionUid: string | null;
  /** The encoded JSON body, or `null` for none. */
  payload: Uint8Array | null;
  /** How long to wait for the whole exchange, in milliseconds. */
  timeoutMs: number;
}
