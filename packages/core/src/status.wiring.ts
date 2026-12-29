import type { IHttpRequester } from '@stainlex/monitor';
import type { YamlSourceService } from '@stainlex/source-positions';
import { createStatusModule, type IStatusModuleParts } from '@stainlex/status';
import type { IClosableStatusDatabase } from '@stainlex/status-runners';
import type { IStatusServerModule } from '@stainlex/status-server';

import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import type { IStatusInitOutcome } from './interfaces/i-status-init-outcome.js';
import { createStatusConfigReader } from './status-config.wiring.js';

/**
 * Binds `status` (F50, design part 1 §3): the status page's rules, and the admin over them.
 *
 * @param options - the front end's clock and randomness.
 * @param yamlSourceService - parses `status.yml` with source positions.
 * @param httpRequester - opens the page's address for `status init`.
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
  return {
    status: {
      statusModule,
      statusConfigService: createStatusConfigReader(yamlSourceService),
      openDatabase: async (filePath): Promise<IClosableStatusDatabase> => {
        const { createStatusRunnersModule } = await import('@stainlex/status-runners');
        return createStatusRunnersModule().openStatusDatabase(filePath);
      },
      loadServerModule: async (): Promise<IStatusServerModule> => {
        const { createStatusServerModule, WebCryptoSecretSource } =
          await import('@stainlex/status-server');
        const secretSource = new WebCryptoSecretSource();
        return createStatusServerModule({ ...parts, statusModule, secretSource });
      },
      init: async (request): Promise<IStatusInitOutcome> => {
        const { createStatusInitService } = await import('./status-init.wiring.js');
        return createStatusInitService(options, httpRequester).init(request);
      },
    },
  };
}
