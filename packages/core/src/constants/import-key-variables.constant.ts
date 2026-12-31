import type { ImportSource } from '@stainlex/status-server';

/** The variable with the API key of each service, for `status import` (F50, design appendix §C). */
export const importKeyVariables: Readonly<Record<`${ImportSource}`, string>> = {
  statuspage: 'STATUSPAGE_API_KEY',
  instatus: 'INSTATUS_API_KEY',
};
