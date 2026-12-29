/** The environment variables of one store's key (F50, design appendix §B, X-1). */
export interface IStoreKeyVariables {
  /** The variable of the S3 endpoint; needed only for a store that is not Amazon's. */
  readonly endpoint: string;
  /** The variable of the access key ID. */
  readonly accessKeyId: string;
  /** The variable of the secret access key. */
  readonly secretAccessKey: string;
  /** The variable of the region; without it the store uses `AWS_REGION`, or a region that works for most stores. */
  readonly region: string;
}
