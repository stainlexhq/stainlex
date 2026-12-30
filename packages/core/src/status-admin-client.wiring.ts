import { GlobalTimer, type IHttpRequester } from '@stainlex/monitor';
import { type ISiteModel, siteModelSchema } from '@stainlex/status';
import { Ajv } from 'ajv';

import { StatusAdminKeyRefusedException } from './exceptions/status-admin-key-refused.exception.js';
import type { IStatusAdminRequest } from './interfaces/i-status-admin-client.js';
import { EnvService } from './services/env.service.js';
import { StatusAdminClientService } from './services/status-admin-client.service.js';

/** What a header can carry; anything else would end up in the words of an error. */
const keyPattern = /^[\x21-\x7e]+$/;

/**
 * Binds the client that a command calls the admin with (F50, design appendix §C).
 *
 * @param request - which admin, and the command.
 * @param httpRequester - makes the calls.
 * @returns the client.
 * @throws {StatusAdminKeyRefusedException} without a key that can be sent.
 * @throws {StatusAdminAddressRefusedException} when the address cannot be called.
 */
export function createStatusAdminClient(
  request: IStatusAdminRequest,
  httpRequester: IHttpRequester,
): StatusAdminClientService {
  const apiKey = new EnvService().resolveStatusAdminKey()?.trim() ?? '';
  if (!keyPattern.test(apiKey)) throw new StatusAdminKeyRefusedException(apiKey !== '');
  return new StatusAdminClientService(request, {
    ...{ httpRequester, apiKey, timer: new GlobalTimer() },
    isSiteModel: new Ajv().compile<ISiteModel>(siteModelSchema),
  });
}
