import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { IPageFileSource } from './i-page-file-source.js';

/** What is copied from where to where (F50, design appendix §B, `publish --to`). */
export interface IOldPageCopyRequest {
  /** The page. */
  pageId: string;
  /** Reads the database, which knows what it can draw itself. */
  reader: IStatusReader;
  /** Where the page is published now. */
  source: IPageFileSource;
  /** The store that is to have the files too. */
  target: IPublishTarget;
  /** Whether the pass that follows takes in the changes made without the admin, so that those of the public page are copied. */
  isTakingIn: boolean;
}
