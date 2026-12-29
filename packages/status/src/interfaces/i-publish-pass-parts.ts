import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IPublishSettings } from './i-publish-settings.js';
import type { ISiteDocumentSource } from './i-site-document-source.js';
import type { IStatusStore } from './i-status-store.js';

/** Everything a publishing pass works with (F50, design part 1 §5.1). */
export interface IPublishPassParts {
  /** The database the page is in. */
  store: IStatusStore;
  /** Where the page is published. */
  target: IPublishTarget;
  /** Draws the files. */
  documentSource: ISiteDocumentSource;
  /** Which page, and where it is read. */
  settings: IPublishSettings;
}
