import type { IStatusModule } from '@stainlex/status';
import type { IClosableStatusDatabase } from '@stainlex/status-runners';
import type { IDoctorSources, IStatusServerModule } from '@stainlex/status-server';

import type { IStatusDoctorRequest } from './i-status-doctor-request.js';

/**
 * Makes what the doctor looks at, but for the database, which the server has open and the command opens.
 *
 * @param request - the settings of the page.
 */
export type CreateDoctorSources = (
  request: IStatusDoctorRequest,
) => Omit<IDoctorSources, 'openReader'>;

/** What `status doctor` is built from. */
export interface IStatusDoctorParts {
  /** Makes the store of an open database. */
  statusModule: IStatusModule;
  /** Has the checks. */
  serverModule: IStatusServerModule;
  /** Makes what the checks look at. */
  createDoctorSources: CreateDoctorSources;
  /**
   * Opens a database that is there.
   *
   * @param filePath - the database file.
   */
  openDatabase: (filePath: string) => Promise<IClosableStatusDatabase>;
}
