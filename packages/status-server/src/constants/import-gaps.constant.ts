import { ImportSource } from '../enums/import-source.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';

/** What a service gives of no account. Nobody is asked for it: the report says so (F50, task 1908). */
export const importGaps: Readonly<Record<ImportSource, readonly ImportSubject[]>> = {
  [ImportSource.statuspage]: [],
  // Of whoever has left there is no list, no state and no export (raw 19 §9).
  [ImportSource.instatus]: [ImportSubject.timeZone, ImportSubject.peopleWhoLeft],
};
