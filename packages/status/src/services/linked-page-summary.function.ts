import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ILinkedPageSummary } from '../interfaces/i-linked-page-summary.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';

/** The states that are trouble, the worst first. Maintenance alone is none, and neither is no answer. */
const troubleFromWorst: readonly LinkedPageState[] = [
  LinkedPageState.majorOutage,
  LinkedPageState.partialOutage,
  LinkedPageState.degraded,
  LinkedPageState.openIncident,
];

/**
 * Sorts the lines of a list, or of one group of it, by what is known of them.
 *
 * @param lines - the lines, in the page's order.
 * @returns them by their kind.
 */
export function summariseLinkedPages(lines: readonly ISiteLinkedPage[]): ILinkedPageSummary {
  const pick = (wanted: LinkedPageState): ISiteLinkedPage[] =>
    lines.filter(({ state }) => state === wanted);
  return {
    lineCount: lines.length,
    readCount: lines.filter(({ state }) => state !== null).length,
    failing: troubleFromWorst.flatMap(pick),
    inWork: pick(LinkedPageState.underMaintenance),
    silent: pick(LinkedPageState.unknown),
    wellCount: pick(LinkedPageState.operational).length,
  };
}

/**
 * Tells whether none of the pages that are read has answered.
 *
 * @param summary - the lines by their kind.
 * @returns whether nothing is known; false for a list of links alone, of which nothing was asked.
 */
export function isNothingKnown({ readCount, silent }: ILinkedPageSummary): boolean {
  return readCount > 0 && silent.length === readCount;
}

/**
 * Finds when any of the lines was last read.
 *
 * @param lines - lines of which nothing is known.
 * @returns the newest good read, in milliseconds since 1970; `null` when there was none.
 */
export function findLastRead(lines: readonly ISiteLinkedPage[]): number | null {
  const reads = lines.flatMap(({ sinceMs }) => sinceMs ?? []);
  return reads.length === 0 ? null : Math.max(...reads);
}
