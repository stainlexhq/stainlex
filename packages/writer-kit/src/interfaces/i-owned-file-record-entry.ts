/** One file of an owned file record (ruling R38). */
export interface IOwnedFileRecordEntry {
  /** The file's POSIX path, relative to the owned prefix. */
  path: string;
  /** The SHA-256 of its text with LF line endings, in hex. */
  hash: string;
}
