/**
 * What an importer's `detect` looks from (M19 design §4.1).
 */
export interface IImportDetectRequest {
  /** The directory `init` or `migrate` runs in, absolute; markers are looked for from here. */
  startDirectory: string;
}
