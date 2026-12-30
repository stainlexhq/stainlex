/**
 * The environment variable that holds each store's S3 endpoint (F50, design appendix §B, X-1). Core gives them from the
 * one table the S3 clients read, so the two cannot disagree.
 */
export interface IStoreEndpointVariables {
  /** The variable of `publishTo`. */
  page: string;
  /** The variable of `backupTo`. */
  backup: string;
  /** The variable of `monitorHistory`. */
  monitorHistory: string;
}
