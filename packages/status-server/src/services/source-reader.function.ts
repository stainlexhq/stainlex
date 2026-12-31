import type { ImportSource } from '../enums/import-source.enum.js';
import type { IImportSourceReader } from '../ports/import-source-reader.port.js';

/**
 * Finds what reads a service.
 *
 * @param readers - one for each service that can be read.
 * @param source - the service.
 * @returns its reader.
 */
export function requireSourceReader(
  readers: readonly IImportSourceReader[],
  source: ImportSource,
): IImportSourceReader {
  const reader = readers.find(({ api }) => api.source === source);
  if (reader === undefined) throw new RangeError(`Nothing here reads ${source}.`);
  return reader;
}
