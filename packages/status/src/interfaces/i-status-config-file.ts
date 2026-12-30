/** `status.yml` as its reader gives it (F50, design appendix §B); `@stainlex/status` reads no file itself. */
export interface IStatusConfigFile {
  /** The file's path, for messages. */
  path: string;
  /** The file exactly as read. */
  bytes: Uint8Array;
}
