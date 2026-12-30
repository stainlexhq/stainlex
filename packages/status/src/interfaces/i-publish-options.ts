/**
 * How a file of the page is written (F50, design part 1 §5.1, appendix §E): its media type, its cache header and the
 * condition the write needs; set one condition at most.
 */
export interface IPublishOptions {
  /** The file's media type. A key has no ending for HTML, so this is what says that a file is a page. */
  contentType: string;
  /** The `Cache-Control` the file is served with. */
  cacheControl: string;
  /** Writes only when the file's current entity tag is this: a replace of what was read. */
  ifMatch?: string;
  /** Writes only when there is no file under the key: a create-only write. */
  ifNoneMatch?: '*';
}
