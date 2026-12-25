import type { SdkJsonService } from '../services/sdk-json.service.js';

/**
 * The services `@stainlex/sdk-json` exposes to core (F45, D172).
 */
export interface ISdkJsonModule {
  /** Builds and serializes SDKJSON. Stateless, so one instance serves the whole run. */
  sdkJsonService: SdkJsonService;
}
