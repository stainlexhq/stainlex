import { ImportSource } from '../enums/import-source.enum.js';

/** What each service is called in a sentence. */
export const importSourceNames: Readonly<Record<ImportSource, string>> = {
  [ImportSource.statuspage]: 'Statuspage',
  [ImportSource.instatus]: 'Instatus',
};
