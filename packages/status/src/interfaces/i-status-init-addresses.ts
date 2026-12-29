/** The three addresses `status init` is given, checked and in the form of `status.yml` (F50, design part 1 §0.1). */
export interface IStatusInitAddresses {
  /** Where readers go, such as `https://status.example.com`. */
  publicUrl: string;
  /** Where the team goes, such as `https://status-admin.example.net`. */
  adminUrl: string;
  /** The public store: `s3://`, `gs://` or a folder inside the current one. */
  publishTo: string;
}
