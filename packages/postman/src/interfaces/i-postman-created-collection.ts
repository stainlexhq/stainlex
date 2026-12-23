/** A collection Postman created from a push (`POST /collections`). */
export interface IPostmanCreatedCollection {
  /** The collection's ID inside its owner's scope. */
  id: string;
  /** The collection's UID, `<ownerId>-<id>`, which `POSTMAN_COLLECTION_UID` takes; the `id` when Postman sends no UID. */
  uid: string;
}
