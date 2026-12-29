import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { DoctorPageFileService } from '../services/doctor-page-file.service.js';
import type { DoctorRequestService } from '../services/doctor-request.service.js';
import type { IDoctorOptions } from './i-doctor-options.js';

/** What the check of the public address works with. */
export interface IDoctorAddressParts {
  /** The address and the public store. */
  options: IDoctorOptions;
  /** Opens the address. */
  requests: DoctorRequestService;
  /** Judges the headers of the files. */
  pageFiles: DoctorPageFileService;
  /** The only source of now. */
  clock: IClock;
  /** Names the test file, and a page that is not there. */
  random: IRandom;
}
