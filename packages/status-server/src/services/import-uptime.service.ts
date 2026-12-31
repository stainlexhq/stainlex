import type { IImportedComponentDay } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IImportUptime } from '../interfaces/i-import-item.js';
import type { IImportComponentParts, IImportTarget } from '../interfaces/i-import-writing.js';
import { toImportRequest } from './import-request.function.js';

const dayMs = 86_400_000;

/**
 * Brings the downtime of the past days over, to the second (F50, design part 2 §8.4, part 3 §13). The day of the import has no
 * total: it is worked out here, from the incidents and the statuses.
 */
export class ImportUptimeService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: IImportComponentParts) {}

  /**
   * Writes the days, after their components.
   *
   * @param target - the import, and the page here.
   */
  async write({ importId, pageId }: IImportTarget): Promise<void> {
    const { componentImports, random, staging } = this.parts;
    const { batchSize } = importRules;
    for await (const batch of staging.readBatches(importId, ImportItemKind.uptime, batchSize)) {
      const days = batch.flatMap(({ document }) => toDays(document));
      if (days.length === 0) continue;
      await componentImports.writeDays(toImportRequest(random, pageId), days);
    }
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
