/** Where a store of `status.yml` really is: its address, and the provider an `s3://` address is opened at. */
export interface IStoreLocation {
  /** The address, as the file has it. */
  address: string;
  /** The endpoint of the store's S3 provider; `undefined` or empty for Amazon. */
  endpoint: string | undefined;
}
