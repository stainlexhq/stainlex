/** The `collection` of the answer to `POST /collections`, narrowed to the identifiers. */
export interface IPostmanCreateAnswerCollection {
  /** The new collection's ID. */
  id: string;
  /** The new collection's UID, when Postman sends one. */
  uid?: string;
}
