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
  /** The page's revision an admin last published. */
  adminRevision: number;
  /** The hash that names the live `site/<hash>.json`. */
  site: string;
  /** Every published file by its key, in the order of the keys; this file and `live.json` are not among them. */
  files: Record<string, IPublishManifestFile>;
}
