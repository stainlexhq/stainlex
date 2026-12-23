/**
 * The collection `postman push --create` made, as `--format json` prints it (`created`, names page §3).
 */
export interface IPostmanCreatedCollectionReport {
  /** The new collection's UID, which `POSTMAN_COLLECTION_UID` takes. */
  uid: string;
}
