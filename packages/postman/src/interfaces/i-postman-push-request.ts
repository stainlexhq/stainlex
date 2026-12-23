/**
 * What `stainlex postman push` asks for (F49 design 2 §5.1), after the front end's usage checks.
 *
 * @remarks
 * The front end has already refused a request with no collection UID and no `--create`, and `--create` without
 * `--workspace`, so at least one of {@link collectionUid} and {@link workspaceId} is set.
 */
export interface IPostmanPushRequest {
  /** Where stainlex was run; `outputDirectory` is resolved against it. */
  startDirectory: string;
  /** `--out`: the directory holding the one `*.postman_collection.json` `generate` wrote. */
  outputDirectory: string;
  /** The collection to update: `--collection`, else `POSTMAN_COLLECTION_UID`; `null` when neither is set. */
  collectionUid: string | null;
  /** `--workspace` under `--create`: where a missing collection is created; `null` without `--create`. */
  workspaceId: string | null;
  /** `--api-url`: the Postman API's base URL. */
  apiUrl: string;
  /** `--api-key-env`: the variable the key was read from, which a missing key names. */
  apiKeyVariable: string;
  /** The key that variable holds, or `null` when it is unset or empty. Never printed, logged or written. */
  apiKey: string | null;
  /** `--prune`: remove the remote requests no generated one matches. */
  isPruning: boolean;
  /** `--dry-run`: read the remote collection, report the change, send nothing else. */
  isDryRun: boolean;
}
