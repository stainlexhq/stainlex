import type { IPublishManifest } from './i-publish-manifest.js';

/** What came of copying the files that only the old store has (F50, design appendix §B, `publish --to`). */
export interface IOldPageCopy {
  /** The old pages that are in the new store now and that the database cannot draw, with the files they load. */
  carriedFiles: IPublishManifest['files'];
  /** How many files were copied, the team's images among them. */
  copiedCount: number;
  /** The keys of the files that could not be read. The database may still draw some of them. */
  unreadKeys: string[];
  /** Whether the list of the published pages could be read. Without it nobody knows of an old page. */
  isListRead: boolean;
}
