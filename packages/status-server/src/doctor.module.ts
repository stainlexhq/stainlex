import { type IStatusStore, StoreConditionCheckService } from '@stainlex/status';

import type { IDoctorOptions, IDoctorSources } from './interfaces/i-doctor-options.js';
import type { IApiRoute } from './interfaces/i-route.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import { ApiDoctorService } from './services/api-doctor.service.js';
import { ApiFrameService } from './services/api-frame.service.js';
import { DoctorAddressService } from './services/doctor-address.service.js';
import { DoctorAdminService } from './services/doctor-admin.service.js';
import { DoctorBackupService } from './services/doctor-backup.service.js';
import { DoctorEmergencyService } from './services/doctor-emergency.service.js';
import { DoctorFeedService } from './services/doctor-feed.service.js';
import { DoctorHostService } from './services/doctor-host.service.js';
import { DoctorMailService } from './services/doctor-mail.service.js';
import { DoctorLinkedPageService } from './services/doctor-linked-page.service.js';
import { DoctorPageFileService } from './services/doctor-page-file.service.js';
import { DoctorProviderService } from './services/doctor-provider.service.js';
import { DoctorRequestService } from './services/doctor-request.service.js';
import { DoctorStoreService } from './services/doctor-store.service.js';
import { DoctorService } from './services/doctor.service.js';

/**
 * Builds one run of `status doctor` (F50, design part 3 §16.1).
 *
 * @remarks
 * This is the one list of its checks, in the order they are shown. A new one is an `IDoctorPart` that joins it here.
 *
 * @param options - the settings, the stores, the database and what the checks ask with.
 * @param parts - the clock, and the randomness that names test files.
 * @returns the doctor. It is for one run, since its checks share what they read.
 */
export function createDoctor(
  options: IDoctorOptions,
  { clock, random }: Pick<IStatusServerModuleParts, 'clock' | 'random'>,
): DoctorService {
  const requests = new DoctorRequestService(options.httpRequester);
  const pageFiles = new DoctorPageFileService(requests);
  const feeds = new DoctorFeedService(options, requests, clock);
  return new DoctorService([
    new DoctorHostService(options, requests, clock),
    new DoctorAdminService(options, requests),
    new DoctorStoreService(options, new StoreConditionCheckService(random), random),
    new DoctorBackupService(options, clock),
    new DoctorEmergencyService(options, clock),
    new DoctorLinkedPageService(options),
    new DoctorAddressService({ options, requests, pageFiles, clock, random }),
    feeds,
    new DoctorProviderService(options, feeds),
    new DoctorMailService(options),
  ]);
}

/**
 * Builds the call that examines the running server (F50, appendix §D).
 *
 * @param store - the store of the open status database.
 * @param sources - what the doctor looks at; without them there is no such call.
 * @param parts - the clock and the randomness.
 * @returns its line for the route table.
 */
export function createDoctorRoutes(
  { reader }: IStatusStore,
  sources: IDoctorSources | undefined,
  parts: IStatusServerModuleParts,
): readonly IApiRoute[] {
  if (sources === undefined) {
    return [];
  }
  const calls = new ApiDoctorService((isProxySeen) =>
    createDoctor({ ...sources, isProxySeen }, parts),
  );
  const frame = new ApiFrameService(reader, parts.random);
  return calls.listCalls().map((line) => frame.buildRoute(line));
}
