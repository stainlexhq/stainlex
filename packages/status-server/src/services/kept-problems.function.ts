import { ChangeTargetKind, ImportedRowKind, type IKeptRow } from '@stainlex/status';

import { changeLogFields } from '../constants/change-log-fields.constant.js';
import { importProblemWords as words } from '../constants/import-problem-words.constant.js';
import { importRules } from '../constants/import-rules.constant.js';
import type { IImportProblem } from '../interfaces/i-import-writing.js';

/** What is said of a row of which only a part was changed here. */
const partNames: ReadonlyMap<ImportedRowKind, string> = new Map([
  [ImportedRowKind.component, words.keptParts.component],
  [ImportedRowKind.componentPlace, words.keptParts.place],
  [ImportedRowKind.componentStatus, words.keptParts.status],
  [ImportedRowKind.componentGroup, words.keptParts.group],
  [ImportedRowKind.componentGroupPlace, words.keptParts.place],
]);

/** What is known of a row that stays: what it is called at Statuspage. */
type Named = Readonly<{ id: string; name: string }>;

/**
 * Says of each thing that somebody changed here that it stays (F50, design part 3 §13).
 *
 * @param kept - what stays: groups or components with one or more of their parts, templates, incidents or planned downtime.
 * @param named - the rows of the batch, for their names.
 * @param whole - what is said of a row that stays as a whole.
 * @returns one line for each, in the order of the rows.
 */
export function toKeptProblems(
  kept: readonly IKeptRow[],
  named: readonly Named[],
  whole: string = words.keptWhole,
): IImportProblem[] {
  const keptById = Map.groupBy(kept, ({ id }) => id);
  return named.flatMap(({ id, name }) => {
    const rows = keptById.get(id);
    if (rows === undefined) return [];
    const parts = rows.flatMap(({ kind }) => partNames.get(kind) ?? []);
    return [{ name, text: parts.length === 0 ? whole : words.keptPartly(parts) }];
  });
}

/** @returns one line for each setting of the page that somebody made here. */
export function toKeptSettings(kept: readonly IKeptRow[]): IImportProblem[] {
  const fields = changeLogFields[ChangeTargetKind.page];
  return kept.map(({ id }) => ({ name: fields.get(id)?.label ?? id, text: words.keptSetting }));
}

/**
 * Says of a component on which days the record of here counts.
 *
 * @param name - the component.
 * @param kept - its days that stay.
 * @returns the line, which names a few of the days.
 */
export function toKeptDays(name: string, kept: readonly IKeptRow[]): IImportProblem {
  const days = kept.flatMap(({ day }) => day ?? []).toSorted();
  const namedDays = days.slice(0, importRules.namedAtMost);
  return { name, text: words.keptDays(namedDays, days.length - namedDays.length) };
}
