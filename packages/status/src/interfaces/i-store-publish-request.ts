import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IOldPageStore } from './i-page-move.js';
import type { IPageFileSource } from './i-page-file-source.js';
import type { IPublishPassParts } from './i-publish-pass-parts.js';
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
  /** The page's own store when `target` is another one, to take the changes along that are on record there; else `null`. */
  oldStore: IOldPageStore | null;
  /** Whether a person takes it on them that the database may be an old copy, when nobody can read what is published. */
  isOlderAllowed: boolean;
  /** Whether to find out only what would be written. */
  isDryRun: boolean;
  /**
   * The compiled `emergencyFileSchema`, with which changes made without the admin are taken into the database; `null` for a
   * preview, which must leave the database alone. A dry run does so in any case.
   */
  isEmergencyFile: IPublishPassParts['isEmergencyFile'];
}
