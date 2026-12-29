import type { IDocumentValidator } from '@stainlex/monitor';

import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { EmergencyFile } from './i-emergency-file.js';
import type { IEmergencySettings } from './i-emergency-settings.js';
import type { ISiteModel } from './i-site-model.js';

/** The compiled schemas of what is read from the public store. Whoever binds the ports compiles them. */
export interface IEmergencyValidators {
  /** `siteModelSchema`. */
  siteModel: IDocumentValidator<ISiteModel>;
  /** `emergencyFileSchema`. */
  emergencyFile: IDocumentValidator<EmergencyFile>;
}

/** Everything writing without the admin works with (F50, design part 1 §5.4). It has no database, and no other secret. */
export interface IEmergencyParts {
  /** The public store. */
  target: IPublishTarget;
  /** The compiled schemas. */
  validators: IEmergencyValidators;
  /** The version of stainlex, and the command. */
  settings: IEmergencySettings;
}
