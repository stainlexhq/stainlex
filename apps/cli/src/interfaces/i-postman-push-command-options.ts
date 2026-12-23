/**
 * The flags of `stainlex postman push`, as commander parses them (F49, design 2 §5.1, names page §1).
 */
export interface IPostmanPushCommandOptions {
  /** `--out <dir>`: the directory holding the collection file `generate` wrote. */
  out: string;
  /** `--collection <uid>`: the collection to update; absent to read `POSTMAN_COLLECTION_UID`. */
  collection?: string;
  /** `--api-key-env <NAME>`: the variable that holds the Postman API key. */
  apiKeyEnv: string;
  /** `--api-url <url>`: the Postman API's base URL. */
  apiUrl: string;
  /** `--prune`: remove the remote requests no generated one matches; `false` when not given. */
  prune: boolean;
  /** `--dry-run`: read the remote collection and report, send nothing else; `false` when not given. */
  dryRun: boolean;
  /** `--create`: create the collection when there is none; `false` when not given. */
  create: boolean;
  /** `--workspace <id>`: the workspace `--create` creates in. */
  workspace?: string;
}
