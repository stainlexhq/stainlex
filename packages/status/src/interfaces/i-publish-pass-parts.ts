import type { IDocumentValidator } from '@stainlex/monitor';

import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { EmergencyFile } from './i-emergency-file.js';
import type { IPublishManifest } from './i-publish-manifest.js';
import type { IPublishSettings } from './i-publish-settings.js';
import type { IStatusStore } from './i-status-store.js';

/** Everything a publishing pass works with (F50, design part 1 §5.1). */
export interface IPublishPassParts {
  /** The database the page is in. */
  store: IStatusStore;
  /** Where the page is published. */
  target: IPublishTarget;
  /** Which page, and where it is read. */
  settings: IPublishSettings;
  /**
   * The compiled `emergencyFileSchema`, with which changes made without the admin are taken into the database; `null` for a
   * pass that must not write there, a preview or a dry run.
   */
  isEmergencyFile: IDocumentValidator<EmergencyFile> | null;
  /**
   * Whether the database notes what the pass publishes; it does when left out. Not for another store than the page's own: the
   * notes say what is public there.
   */
  isNoted?: boolean;
  /**
   * Says, once the page was read, whether that must not be public yet, as while an import has brought only a part; never held when left
   * out.
   */
  isHeld?: () => Promise<boolean>;
  /** Pages that were copied into the store from another one, to publish as they are; none when left out. */
  carriedFiles?: IPublishManifest['files'];
}
