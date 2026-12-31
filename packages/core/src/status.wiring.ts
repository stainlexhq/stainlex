import type { IHttpRequester } from '@stainlex/monitor';
import type { YamlSourceService } from '@stainlex/source-positions';
import {
  createCommandTimeService,
  createStatusModule,
  type EmergencyPublishService,
  type IStatusModule,
  type IStatusModuleParts,
  type IStorePublishOutcome,
} from '@stainlex/status';
import type { IClosableStatusDatabase } from '@stainlex/status-runners';
import type { IDoctorReport, IMadeBackup, IStatusServerModule } from '@stainlex/status-server';

import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { IStatusCore } from './interfaces/i-status-core.js';
import type { IStatusEmergencyPublishOutcome } from './interfaces/i-status-emergency-publish-outcome.js';
import type { IStatusInitOutcome } from './interfaces/i-status-init-outcome.js';
import type { IStatusRestoreOutcome } from './interfaces/i-status-restore-outcome.js';
import type { IStatuspageImportOutcome } from './interfaces/i-statuspage-import-request.js';
import type { StatusAdminClientService } from './services/status-admin-client.service.js';
import type { StatusEmergencyService } from './services/status-emergency.service.js';
import type { StatusPublishService } from './services/status-publish.service.js';
import { createStatusConfigReader } from './status-config.wiring.js';

/**
 * Binds `status` (F50, design part 1 §3): the status page's rules, and the admin over them.
 *
 * @param options - the front end's clock and randomness.
 * @param yamlSourceService - parses `status.yml` with source positions.
 * @param httpRequester - opens the page's address for `status init`, and calls Slack and the heartbeat for `status serve`.
 * @returns what `IStainlexCore.loadStatus` gives.
 * @remarks
 * `core.module.ts` imports this file when a command first asks for the status page, so no other command loads its rules.
 * The admin and the adapters are loaded only when a command asks for them, because writing without the admin must not
 * depend on a server that loads.
 */
export function createStatusCore(
  options: ICoreOptions,
  yamlSourceService: YamlSourceService,
  httpRequester: IHttpRequester,
): IStatusCore {
  const parts: IStatusModuleParts = { clock: options.clock, random: options.random };
  const statusModule = createStatusModule(parts);
  const loadServerModule = (): Promise<IStatusServerModule> => loadServer(parts, statusModule);
  const loadPublishService = async (): Promise<StatusPublishService> => {
    const { createStatusPublishService } = await import('./status-publish.wiring.js');
    return createStatusPublishService(options, httpRequester, statusModule);
  };
  return {
    statusModule,
    commandTimeService: createCommandTimeService(options.clock),
    ...createEmergencyMethods(options, httpRequester, statusModule),
    ...createAdminClientMethods(httpRequester),
    statusConfigService: createStatusConfigReader(yamlSourceService),
    openDatabase: async (filePath): Promise<IClosableStatusDatabase> => {
      const { createStatusRunnersModule } = await import('@stainlex/status-runners');
      return createStatusRunnersModule().openStatusDatabase(filePath);
    },
    loadServerModule,
    serve: async (request, signal): Promise<void> => {
      const { createStatusServeService } = await import('./status-serve.wiring.js');
      const serverModule = await loadServerModule();
      await createStatusServeService(options, httpRequester, statusModule, serverModule).serve(
        request,
        signal,
      );
    },
    publish: async (request): Promise<IStorePublishOutcome> =>
      (await loadPublishService()).publish(request),
    preview: async (request): Promise<IStorePublishOutcome> =>
      (await loadPublishService()).preview(request),
    ...createDatabaseCommands(options, httpRequester, statusModule, loadServerModule),
    doctor: async (request): Promise<IDoctorReport> => {
      const { createStatusDoctorService } = await import('./status-doctor.wiring.js');
      const serverModule = await loadServerModule();
      return createStatusDoctorService(options, httpRequester, statusModule, serverModule).examine(
        request,
      );
    },
    init: async (request): Promise<IStatusInitOutcome> => {
      const { createStatusInitService } = await import('./status-init.wiring.js');
      return createStatusInitService(options, httpRequester).init(request);
    },
  };
}

/** Binds what the commands do without the admin: they load neither it nor a database. */
function createEmergencyMethods(
  options: ICoreOptions,
  httpRequester: IHttpRequester,
  statusModule: IStatusModule,
): Pick<IStatusCore, 'openEmergencyPublisher' | 'publishWithoutAdmin'> {
  const loadEmergencyService = async (): Promise<StatusEmergencyService> => {
    const { createStatusEmergencyService } = await import('./status-emergency.wiring.js');
    return createStatusEmergencyService(options, httpRequester, statusModule);
  };
  return {
    openEmergencyPublisher: async (request): Promise<EmergencyPublishService> =>
      (await loadEmergencyService()).open(request),
    publishWithoutAdmin: async (request): Promise<IStatusEmergencyPublishOutcome> =>
      (await loadEmergencyService()).publish(request),
  };
}

/** Binds what the commands do through the admin: they need its address and an API key, and neither a store nor a database. */
function createAdminClientMethods(
  httpRequester: IHttpRequester,
): Pick<IStatusCore, 'openAdminClient' | 'writePreview'> {
  return {
    openAdminClient: async (request): Promise<StatusAdminClientService> => {
      const { createStatusAdminClient } = await import('./status-admin-client.wiring.js');
      return createStatusAdminClient(request, httpRequester);
    },
    writePreview: async (request): Promise<void> => {
      const { writePreviewFolder } = await import('./services/preview-folder.function.js');
      await writePreviewFolder(request);
    },
  };
}

/** Loads and builds the admin. */
async function loadServer(
  parts: IStatusModuleParts,
  statusModule: IStatusModule,
): Promise<IStatusServerModule> {
  const { createStatusServerModule, WebCryptoSecretSource } =
    await import('@stainlex/status-server');
  const secretSource = new WebCryptoSecretSource();
  return createStatusServerModule({ ...parts, statusModule, secretSource });
}

/**
 * Binds the commands that copy the database, put a copy in its place (F50, design part 3 §16.2), or import into it (§13).
 *
 * @param options - the front end's clock and randomness.
 * @param httpRequester - calls Cloud Storage and Statuspage.
 * @param statusModule - the rules of the page.
 * @param loadServerModule - loads the admin when a command runs.
 * @returns the commands.
 */
function createDatabaseCommands(
  options: ICoreOptions,
  httpRequester: IHttpRequester,
  statusModule: IStatusModule,
  loadServerModule: () => Promise<IStatusServerModule>,
): Pick<IStatusCore, 'backUp' | 'importStatuspage' | 'restore'> {
  return {
    backUp: async (request): Promise<IMadeBackup> => {
      const { createStatusBackupService } = await import('./status-backup.wiring.js');
      const serverModule = await loadServerModule();
      return createStatusBackupService(options, httpRequester, statusModule, serverModule).backUp(
        request,
      );
    },
    importStatuspage: async (request, signal): Promise<IStatuspageImportOutcome> => {
      const { createStatuspageImportService } = await import('./statuspage-import.wiring.js');
      const serverModule = await loadServerModule();
      return createStatuspageImportService(
        ...([options, httpRequester, statusModule, serverModule] as const),
      ).import(request, signal);
    },
    restore: async (request): Promise<IStatusRestoreOutcome> => {
      const { createStatusRestoreService } = await import('./status-restore.wiring.js');
      const serverModule = await loadServerModule();
      return createStatusRestoreService(options, statusModule, serverModule).restore(request);
    },
  };
}
