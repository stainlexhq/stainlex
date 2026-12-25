import {
  type ISdkModel,
  type ISecuritySchemeModel,
  OptionTransportLocation,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';

import type { ICliCredentialNames } from '../interfaces/i-cli-credential-names.js';

/** The header a scheme that is not an API key sends its credential in. */
const authorizationHeader = 'Authorization';

/** The header a security scheme uses, or `null` for a key in the query. */
const findSchemeHeader = ({
  apiKeyLocation,
  apiKeyName,
  kind,
}: ISecuritySchemeModel): string | null => {
  if (kind !== SecuritySchemeKind.apiKey) {
    return authorizationHeader;
  }
  if (apiKeyLocation === ParameterLocation.cookie) {
    return 'Cookie';
  }
  return apiKeyLocation === ParameterLocation.header ? apiKeyName : null;
};

/**
 * Lists the names the API's credentials travel under: each security scheme's, then each client
 * option's that is sent on every request. An option bound to no scheme is listed too: nothing says
 * whether its value is secret, so it is never printed. The one list the debug log and the error messages
 * are both given (ruling R45).
 *
 * @param model - the SDK model.
 * @returns the names, each once, in the order the model declares them.
 */
export const listCredentialNames = ({ client }: ISdkModel): ICliCredentialNames => {
  const transports = client.options.flatMap(({ transport }) =>
    transport === null ? [] : [transport],
  );
  const listTransportNames = (location: OptionTransportLocation): string[] =>
    transports.filter((transport) => transport.location === location).map(({ name }) => name);
  const queryKeys = client.securitySchemes
    .filter(({ apiKeyLocation }) => apiKeyLocation === ParameterLocation.query)
    .flatMap(({ apiKeyName }) => (apiKeyName === null ? [] : [apiKeyName]));
  const headers = client.securitySchemes.flatMap((scheme) => findSchemeHeader(scheme) ?? []);
  return {
    headers: [...new Set([...headers, ...listTransportNames(OptionTransportLocation.header)])],
    queryParams: [...new Set([...queryKeys, ...listTransportNames(OptionTransportLocation.query)])],
  };
};
