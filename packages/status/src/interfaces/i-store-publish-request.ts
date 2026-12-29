import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IPageFileSource } from './i-page-file-source.js';
import type { IPublishSettings } from './i-publish-settings.js';
import type { IStatusStore } from './i-status-store.js';

/** What a command on the host publishes, and where (F50, design appendix §C). */
export interface IStorePublishRequest {
  /** The store of the open database. */
  store: IStatusStore;
  /** Where the page goes. */
  target: IPublishTarget;
  /** Where readers open it, and the version of stainlex. */
  settings: Omit<IPublishSettings, 'pageId'>;
  /**
   * Where the page is published now, when `target` is another place than that: old pages and images are copied from it. `null`
   * for the page's own store.
   */
  source: IPageFileSource | null;
  /** Whether to find out only what would be written. */
  isDryRun: boolean;
}
