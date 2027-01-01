import type { IDocumentValidator } from '@stainlex/monitor';

import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { EmergencyFile } from './i-emergency-file.js';
import type { ISiteModel } from './i-site-model.js';
import type { IStatusStore } from './i-status-store.js';

/** What catches a restored database up with the public page (F50, design part 3 §16.2). */
export interface IRestoreCatchUpParts {
  /** The store of the open database. */
  store: IStatusStore;
  /** The public store. It is only read. */
  target: IPublishTarget;
  /** The compiled `siteModelSchema`. */
  isSiteModel: IDocumentValidator<ISiteModel>;
  /** The compiled `emergencyFileSchema`, for the changes made without the admin that the page holds already. */
  isEmergencyFile: IDocumentValidator<EmergencyFile>;
}
