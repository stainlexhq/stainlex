import type { IHttpRequester } from '@stainlex/monitor';
import type { YamlSourceService } from '@stainlex/source-positions';
import {
  createCommandTimeService,
  createStatusModule,
  type EmergencyPublishService,
  type IStatusModuleParts,
  type IStorePublishOutcome,
} from '@stainlex/status';
import type { IClosableStatusDatabase } from '@stainlex/status-runners';
import type { IDoctorReport, IStatusServerModule } from '@stainlex/status-server';

import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import type { IStatusEmergencyPublishOutcome } from './interfaces/i-status-emergency-publish-outcome.js';
import type { IStatusInitOutcome } from './interfaces/i-status-init-outcome.js';
import type { StatusEmergencyService } from './services/status-emergency.service.js';
import type { StatusPublishService } from './services/status-publish.service.js';
import { createStatusConfigReader } from './status-config.wiring.js';

/**
 * Binds `status` (F50, design part 1 §3): the status page's rules, and the admin over them.
 *
 * @param options - the front end's clock and randomness.
 * @param yamlSourceService - parses `status.yml` with source positions.
 * @param httpRequester - opens the page's address for `status init`, and calls Slack and the heartbeat for `status serve`.
 * @returns the pipeline field.
 * @remarks
 * The admin and the adapters are loaded only when a command asks for them, because writing without the admin must not
 * depend on a server that loads.
 */
export function createStatusMethods(
  options: ICoreOptions,
  yamlSourceService: YamlSourceService,
  httpRequester: IHttpRequester,
): Pick<IStainlexCore, 'status'> {
  const parts: IStatusModuleParts = { clock: options.clock, random: options.random };
  const statusModule = createStatusModule(parts);
  const loadServerModule = async (): Promise<IStatusServerModule> => {
    const { createStatusServerModule, WebCryptoSecretSource } =
      await import('@stainlex/status-server');
    const secretSource = new WebCryptoSecretSource();
    return createStatusServerModule({ ...parts, statusModule, secretSource });
  };
  const loadPublishService = async (): Promise<StatusPublishService> => {
    const { createStatusPublishService } = await import('./status-publish.wiring.js');
    return createStatusPublishService(options, httpRequester, statusModule);
  };
  const loadEmergencyService = async (): Promise<StatusEmergencyService> => {
    const { createStatusEmergencyService } = await import('./status-emergency.wiring.js');
    return createStatusEmergencyService(options, httpRequester, statusModule);
  };
  return {
    status: {
      statusModule,
      commandTimeService: createCommandTimeService(options.clock),
      openEmergencyPublisher: async (request): Promise<EmergencyPublishService> =>
        (await loadEmergencyService()).open(request),
      publishWithoutAdmin: async (request): Promise<IStatusEmergencyPublishOutcome> =>
        (await loadEmergencyService()).publish(request),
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
      doctor: async (request): Promise<IDoctorReport> => {
        const { createStatusDoctorService } = await import('./status-doctor.wiring.js');
        const serverModule = await loadServerModule();
        return createStatusDoctorService(
          options,
          httpRequester,
          statusModule,
          serverModule,
        ).examine(request);
      },
      init: async (request): Promise<IStatusInitOutcome> => {
        const { createStatusInitService } = await import('./status-init.wiring.js');
        return createStatusInitService(options, httpRequester).init(request);
      },
    },
  };
}
