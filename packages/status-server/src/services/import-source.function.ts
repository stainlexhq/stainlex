import { ImportSource } from '../enums/import-source.enum.js';
import type { IImportSourceNote } from '../interfaces/i-import-source-note.js';

/**
 * Says which service an import is from (F50, task 1906).
 *
 * @param note - its row, its report or its result.
 * @returns the service; Statuspage when none is noted.
 */
export function readImportSource({ source }: IImportSourceNote): ImportSource {
  return source ?? ImportSource.statuspage;
}

/**
 * Notes which service an import is from.
 *
 * @param source - the service.
 * @returns what is kept: nothing for Statuspage, so that its rows stay as release 0.6 wrote them.
 */
export function toImportSourceNote(source: ImportSource): IImportSourceNote {
  return source === ImportSource.statuspage ? {} : { source };
}
