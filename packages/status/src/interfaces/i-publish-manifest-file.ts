/** One published file as `publish.json` lists it (F50, appendix §F). */
export interface IPublishManifestFile {
  /** The SHA-256 of its bytes, in hexadecimal. */
  sha256: string;
  /** The tag the store gave its write. */
  entityTag: string;
}
