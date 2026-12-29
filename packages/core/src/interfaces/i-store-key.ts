/** The key of the page's store, as `status init` is given it (F50, design part 1 §0.1). Never printed or logged. */
export interface IStoreKey {
  /** The S3 endpoint; empty for Amazon S3. */
  endpoint: string;
  /** The access key ID; empty to use the standard AWS credentials. */
  accessKeyId: string;
  /** The secret access key; empty when the ID is. */
  secretAccessKey: string;
}
