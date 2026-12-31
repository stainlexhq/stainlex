import type { IStatusReader } from '@stainlex/status';

import { importGaps } from '../constants/import-gaps.constant.js';
import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import type { IImportLeftFacts } from '../interfaces/i-import-facts.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { INamedThings } from '../interfaces/i-import-report.js';
import { toNamedThings } from './import-facts.function.js';

/** A row with a name. */
interface INameRow {
  name: string;
}

/** Whether an update of an incident gives a component a percentage of its own. */
const hasOwnPercentage = `EXISTS (SELECT 1 FROM json_each(documentJson, '$.incident_updates') AS written,
      json_each(written.value, '$.affected_components') AS said
    WHERE said.value ->> 'own_percentage' IS NOT NULL)`;

/** Whether an incident here has a postmortem, of which nobody could tell now whether readers see it at the old page. */
const isPostmortemKept = `documentJson ->> 'is_postmortem_unproven' = 1
    AND EXISTS (SELECT 1 FROM incident WHERE incident.id = externalId AND postmortemText IS NOT NULL)`;

/** Whether an incident or a maintenance is on the page here. */
const isEventHere = 'EXISTS (SELECT 1 FROM incident WHERE incident.id = externalId)';

/** Whether a component or a group is on the page here. */
const isComponentHere = `(EXISTS (SELECT 1 FROM component WHERE component.id = externalId AND archivedAt IS NULL)
    OR EXISTS (SELECT 1 FROM componentGroup WHERE componentGroup.id = externalId))`;

/** @returns everything that has a state nobody here knows, over all lists. */
function joinUnknownThings(lists: ReadonlyArray<IImportItem<ImportItemKind.list>>): INamedThings {
  const all = lists.map(({ document }) => document.unknownThings ?? { count: 0, names: [] });
  return {
    count: all.reduce((sum, { count }) => sum + count, 0),
    names: all.flatMap(({ names }) => names).slice(0, importRules.namedAtMost),
  };
}

/** Finds out what of an account stays where it is, beside what every account lacks (F50, task 1908). It only reads. */
export class ImportLeftFactsService {
  /** @param reader - reads the staging table. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Counts and names it.
   *
   * @param importId - the import.
   * @param source - the service it is from.
   * @param lists - how far each list is, which has what of it was not staged.
   * @returns the counts, and the names of the first. What the public page does not show is only a number.
   */
  async readFacts(
    importId: string,
    source: ImportSource,
    lists: ReadonlyArray<IImportItem<ImportItemKind.list>>,
  ): Promise<IImportLeftFacts> {
    const { hiddenComponent, incident, maintenance, notice, unprovenMaintenance } = ImportItemKind;
    const [
      notices,
      ownPercentages,
      repeatedMaintenances,
      unprovenPostmortems,
      keptPostmortems,
      hiddenComponents,
      keptComponents,
      unprovenMaintenances,
      keptMaintenances,
    ] = await Promise.all([
      this.readNames(importId, notice, 'TRUE'),
      this.readNames(importId, incident, hasOwnPercentage),
      this.readNames(importId, incident, "documentJson ->> 'is_repeated' = 1"),
      this.readNames(importId, incident, "documentJson ->> 'is_postmortem_unproven' = 1"),
      this.readNames(importId, incident, isPostmortemKept),
      this.readNames(importId, hiddenComponent, 'TRUE'),
      this.readNames(importId, hiddenComponent, isComponentHere),
      this.readNames(importId, unprovenMaintenance, 'TRUE'),
      this.readNames(importId, unprovenMaintenance, isEventHere),
    ]);
    const eventKinds: readonly string[] = [incident, maintenance];
    return {
      ...{ notices, ownPercentages, repeatedMaintenances, notGiven: importGaps[source] },
      ...{ unprovenPostmortems, keptPostmortems, hiddenComponents, keptComponents },
      ...{ unprovenMaintenances, keptMaintenances },
      hiddenEventCount: lists
        .filter(({ externalId }) => eventKinds.includes(externalId))
        .reduce((sum, { document }) => sum + (document.hiddenCount ?? 0), 0),
      unknownThings: joinUnknownThings(lists),
    };
  }

  /** Reads what some rows are called. The condition is a text of ours. */
  private async readNames(
    importId: string,
    kind: ImportItemKind,
    condition: string,
  ): Promise<INamedThings> {
    const rows = await this.reader.readAll<INameRow>({
      sql: `SELECT documentJson ->> 'name' AS name FROM importItem
  WHERE importId = ?1 AND kind = ?2 AND ${condition} ORDER BY externalId`,
      values: [importId, kind],
    });
    return toNamedThings(rows.map(({ name }) => name));
  }
}
