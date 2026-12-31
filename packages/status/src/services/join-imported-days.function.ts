import type { IImportedDaysRow } from '../interfaces/i-imported-days-row.js';
import type { ISiteImportedDayRow } from '../interfaces/i-site-imported-day-row.js';

const dayMs = 86_400_000;

/** How many characters `YYYY-MM-DD` has. */
const dayLength = 10;

/**
 * Joins the imported days of a component that are next to each other and had the same downtime (F50, design part 2 §8.4).
 *
 * @remarks
 * Nothing is lost: each day of a run had exactly its numbers. The days come as one text for each component, because a page of
 * 1,100 components has 99,000 of them, and as rows they would take half of a publishing pass.
 *
 * @param row - the days of one component.
 * @returns the runs, the oldest first.
 */
export function joinImportedDays({
  componentId,
  daysText,
}: IImportedDaysRow): ISiteImportedDayRow[] {
  const runs: Array<Required<ISiteImportedDayRow>> = [];
  let downtimeBefore = '';
  let dayBeforeMs = 0;
  // The database does not promise an order within the text.
  for (const entry of daysText.split(',').sort()) {
    const [day, downtime] = [entry.slice(0, dayLength), entry.slice(dayLength + 1)];
    const atMs = Date.parse(day);
    const last = runs.at(-1);
    if (last !== undefined && downtime === downtimeBefore && atMs - dayBeforeMs === dayMs) {
      last.dayCount += 1;
    } else {
      const [majorSeconds = 0, partialSeconds = 0] = downtime.split(' ').map(Number);
      runs.push({ componentId, day, dayCount: 1, majorSeconds, partialSeconds });
    }
    [downtimeBefore, dayBeforeMs] = [downtime, atMs];
  }
  return runs;
}
