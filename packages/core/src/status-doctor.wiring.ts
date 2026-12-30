import { dirname } from 'node:path';

import type { IHttpRequester } from '@stainlex/monitor';
import { s3StoreVariables } from '@stainlex/monitor-runners';
import type { IStatusMailOutcome, IStatusModule } from '@stainlex/status';
import {
  createStatusRunnersModule,
  NodeDnsLookup,
  NodeHostDisk,
  RoutingPublishTarget,
  SmtpStatusMailer,
  StoreCredentialsService,
  type StoreRole,
  toKeylessAddress,
} from '@stainlex/status-runners';
import type { IDoctorStore, IStatusServerModule } from '@stainlex/status-server';

import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { CreateDoctorSources } from './interfaces/i-status-doctor-parts.js';
import { EnvService } from './services/env.service.js';
import { StatusDoctorService } from './services/status-doctor.service.js';
import { createStatusStoreClients } from './status-store-clients.wiring.js';

/**
 * How long a store may take: two tries, and then the check says why it failed. Without a limit a store that hangs would also
 * keep the command from ending.
 */
const storeCallLimits = { requestTimeoutMs: 4_000, maxAttempts: 2 };

/**
 * Binds what `status doctor` looks at (F50, design part 3 §16.1): each store with its own variables, the DNS and the disk.
 *
 * @param options - the front end's clock.
 * @param httpRequester - opens the page and the admin, and calls Cloud Storage.
 * @returns what makes the sources of a run. The server and the command on the host use the same.
 */
export function createDoctorSourcesFactory(
  { clock }: Pick<ICoreOptions, 'clock'>,
  httpRequester: IHttpRequester,
): CreateDoctorSources {
  const variables = new EnvService().resolveStatusStoreVariables();
  const credentials = new StoreCredentialsService({ read: (): typeof variables => variables });
  return ({
    adminPort,
    config,
    configDiagnostics,
    configDirectory,
    databasePath,
    offParts,
  }): ReturnType<CreateDoctorSources> => {
    const toStore = (role: StoreRole, address: string): IDoctorStore => ({
      address,
      checkCredentials: () => credentials.checkCredentials(role, address),
      open: () =>
        new RoutingPublishTarget(address, {
          ...createStatusStoreClients(role, variables, httpRequester, clock),
          s3Client: credentials.createS3Client(role, storeCallLimits),
          startDirectory: configDirectory,
        }),
      toKeylessAddress: (key) =>
        toKeylessAddress(address, key, variables[s3StoreVariables[role].endpoint]),
    });
    const { backupTo, email, monitorHistory = [], publishTo } = config;
    return {
      ...{ config, configDiagnostics, offParts, httpRequester },
      serverUrl: `http://127.0.0.1:${String(adminPort)}`,
      stores: {
        page: publishTo === undefined ? null : toStore('page', publishTo),
        backup: backupTo === undefined ? null : toStore('backup', backupTo),
        monitorHistory: monitorHistory.map((address) => toStore('monitorHistory', address)),
      },
      checkMailLogin:
        email === undefined
          ? undefined
          : (): Promise<IStatusMailOutcome> => new SmtpStatusMailer(email).checkLogin(),
      dnsLookup: new NodeDnsLookup(),
      hostDisk: new NodeHostDisk(dirname(databasePath)),
    };
  };
}

/**
 * Binds `status doctor` on the host.
 *
 * @param options - the front end's clock.
 * @param httpRequester - opens the page and the admin.
 * @param statusModule - makes the store of an open database.
 * @param serverModule - has the checks.
 * @returns the service. It is loaded only when the command runs, since it brings the adapters of the stores.
 */
export function createStatusDoctorService(
  options: ICoreOptions,
  httpRequester: IHttpRequester,
  statusModule: IStatusModule,
  serverModule: IStatusServerModule,
): StatusDoctorService {
  const runnersModule = createStatusRunnersModule();
  return new StatusDoctorService({
    ...{ statusModule, serverModule },
    createDoctorSources: createDoctorSourcesFactory(options, httpRequester),
    openDatabase: (filePath) => runnersModule.openStatusDatabase(filePath),
  });
}
