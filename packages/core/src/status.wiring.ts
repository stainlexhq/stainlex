import type { IHttpRequester } from '@stainlex/monitor';
import type { YamlSourceService } from '@stainlex/source-positions';
import { createStatusModule, type IStatusModuleParts } from '@stainlex/status';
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
 * The admin is loaded only when a command asks for it, because writing without the admin must not depend on a server
 * that loads; `status init` is loaded in the same way, with the stores. The adapters of `@stainlex/status-runners` are
 * bound here as they land.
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
