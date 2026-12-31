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
 * Finds a service by the word that a form or an address has for it.
 *
 * @param text - the word; `null` when there is none.
 * @returns the service; `undefined` for no word, and for one that names none.
 */
export function findNamedSource(text: string | null): ImportSource | undefined {
  return Object.values(ImportSource).find((source) => source === text);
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
