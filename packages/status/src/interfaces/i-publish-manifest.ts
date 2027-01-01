import type { ILiveDocument } from './i-live-document.js';
import type { IPublishManifestFile } from './i-publish-manifest-file.js';

/**
 * `publish.json` (F50, design part 1 §5.1, appendix §F): what is live. Writing it, only over the version that was read, is
 * what makes a pass count.
 */
export interface IPublishManifest {
  /** The shape's version. */
  schemaVersion: number;
  /** The serial number of the published pages. It only rises. */
  serial: number;
  /** When the published data last changed, so that a pass can tell from this file alone that nothing did. */
  changedAtMs: number;
  /** When it was written, in UTC, such as `2026-12-29T14:44:00.000Z`. */
  writtenAt: string;
  /** Who wrote it. */
  writer: ILiveDocument['writer'];
  /** The version of stainlex that wrote it. */
  generator: string;
  /**
   * The mark of the last content change in the database that an admin published from (`change.mark`). A database whose log does
   * not have it is an old copy, whatever its revision. It is random and made by the server: a change's id may be a text of
   * whoever made it, and this file is public. `null` when nobody had changed the page.
   */
  adminChangeMark: string | null;
  /** The hash that names the live `site/<hash>.json`. */
  site: string;
  /** Every published file by its key, in the order of the keys; this file and `live.json` are not among them. */
  files: Record<string, IPublishManifestFile>;
  /** The keys `listImageKeys` gives: the team's own images. The admin stores these files itself, so they are not in `files`. */
  images: string[];
  /**
   * The files that left `files` or `images` and are still in the store, with the time they left, in milliseconds since 1970.
   * A stopped delete is finished from it, and an asset stays for a day longer.
   * The time is 0 for a `site/<hash>.json` that the admin replaced: it goes at once, as it may hold a text that was corrected.
   */
  dropped: Record<string, number>;
}
