/** Where in an object store the files of a page are: a bucket, and what each object's name begins with (F50). */
export interface IObjectPrefix {
  /** The bucket's name. */
  bucket: string;
  /** The folder in the bucket, without a `/` at its end; empty for the whole bucket. */
  prefix: string;
}
