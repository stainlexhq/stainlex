import type { IImportedComponentDay, IKeptRow } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IImportUptime } from '../interfaces/i-import-item.js';
import type {
  IImportProblem,
  IImportTarget,
  IImportUptimeParts,
} from '../interfaces/i-import-writing.js';
import { toImportRequest } from './import-request.function.js';
import { toKeptDays } from './kept-problems.function.js';

const dayMs = 86_400_000;

/**
 * Brings the downtime of the past days over, to the second (F50, design part 2 §8.4, part 3 §13). The day of the import has no
 * total: it is worked out here, from the incidents and the statuses.
 */
export class ImportUptimeService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: IImportUptimeParts) {}

  /**
   * Writes the days, after their components.
   *
   * @param target - the import, and the page here.
   * @returns the components that were down here on some of the days, which count by the record of here.
   */
  async write({
    beforeBatch,
    importId,
    pageId,
  }: IImportTarget): Promise<readonly IImportProblem[]> {
    const { dayImports, random, staging } = this.parts;
    const { batchSize } = importRules;
    const kept: IKeptRow[] = [];
    for await (const batch of staging.readBatches(
      importId,
      ImportItemKind.uptime,
      batchSize,
      beforeBatch,
    )) {
      const days = batch.flatMap(({ document }) => toDays(document));
      if (days.length === 0) continue;
      kept.push(...(await dayImports.write(toImportRequest(random, pageId), days)));
    }
    const keptById = Map.groupBy(kept, ({ id }) => id);
    return Promise.all(
      [...keptById].map(async ([id, rows]) => {
        const component = await staging.find(importId, ImportItemKind.component, id);
        return toKeptDays(component?.document.name ?? id, rows);
      }),
    );
  }
}

/** @returns each day of a range; none when Statuspage gives no uptime. A range of several days has no downtime on any. */
function toDays(range: IImportUptime): IImportedComponentDay[] {
  const { componentId, firstDay, lastDay, majorSeconds, partialSeconds } = range;
  if (majorSeconds === null || partialSeconds === null) return [];
  const firstMs = Date.parse(firstDay);
  const count = (Date.parse(lastDay) - firstMs) / dayMs + 1;
  return Array.from({ length: count }, (_value, place) => {
    const day = new Date(firstMs + place * dayMs).toISOString().slice(0, 10);
    return { componentId, day, majorSeconds, partialSeconds };
  });
}
