import type { IHttpRequester } from '@stainlex/monitor';
import type { IRandom } from '@stainlex/writer-kit';

import { InitStoreCheckService } from './services/init-store-check.service.js';
import { StoreConditionCheckService } from './services/store-condition-check.service.js';

/**
 * Builds the check that `status init` makes of the public store and its address (F50, design part 1 §0.1).
 *
 * @param httpRequester - opens the public address.
 * @param random - names what is written for the test.
 * @returns the check.
 */
export function createInitStoreCheckService(
  httpRequester: IHttpRequester,
  random: IRandom,
): InitStoreCheckService {
  return new InitStoreCheckService(new StoreConditionCheckService(random), httpRequester, random);
}
