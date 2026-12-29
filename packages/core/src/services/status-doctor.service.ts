import type { IDoctorReport } from '@stainlex/status-server';

import type { IStatusDoctorParts } from '../interfaces/i-status-doctor-parts.js';
import type { IStatusDoctorRequest } from '../interfaces/i-status-doctor-request.js';

/** Runs `status doctor` on the host, with or without a running server (F50, design part 3 §16.1). */
export class StatusDoctorService {
  /** @param parts - the checks and what they look at. */
  constructor(private readonly parts: IStatusDoctorParts) {}

  /**
   * Makes every check once.
   *
   * @param request - the settings of the page, and where its database is.
   * @returns what was found. A database that cannot be opened is one of the findings.
   */
  async examine(request: IStatusDoctorRequest): Promise<IDoctorReport> {
    const { createDoctorSources, openDatabase, serverModule, statusModule } = this.parts;
    // One connection for all the checks. Whether it opens is for one of them to say.
    const opening = openDatabase(request.databasePath);
    const opened = opening.catch(() => null);
    const doctor = serverModule.createDoctor({
      ...createDoctorSources(request),
      openReader: () => opening.then((database) => statusModule.createStore(database).reader),
      isProxySeen: false,
    });
    try {
      return await doctor.run();
    } finally {
      (await opened)?.close();
    }
  }
}
