import { linkedPageLimits } from '../constants/linked-page-limits.constant.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ILinkedPageShown } from '../interfaces/i-linked-page-shown.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { ISiteModelSource } from '../interfaces/i-site-model-source.js';

/** The lines of the list, and what each shows. */
type LinkedPageSource = Pick<ISiteModelSource, 'linkedPages' | 'rows'>;

/**
 * Makes the public lines of the list of other status pages (F50, hub design H3.2).
 *
 * @remarks
 * Every field is copied by its name, as in `SiteModelMapperService`. The time of the last read is not among them, since it
 * would make a new edition each minute.
 */
export class LinkedPageMapperService {
  /**
   * Makes the lines.
   *
   * @param source - the rows, and what each line shows now.
   * @returns the lines, in the order of the rows.
   * @throws Error when nobody has worked out what a line shows: it must never be guessed.
   */
  mapLinkedPages({ linkedPages, rows }: LinkedPageSource): ISiteLinkedPage[] {
    return rows.linkedPages.map((row) => {
      const shown = linkedPages.get(row.id);
      if (shown === undefined) throw new Error(`The linked page ${row.id} has no state.`);
      return {
        id: row.id,
        name: row.name,
        url: row.url,
        groupName: row.groupName,
        position: row.position,
        logoKey: row.logoKey,
        createdAtMs: row.createdAtMs,
        updatedAtMs: row.updatedAtMs,
        state: shown.state,
        sinceMs: shown.sinceMs,
        stateBefore: shown.stateBefore,
      };
    });
  }

  /**
   * Finds when the list last began to show another state. The change log does not have it, as a read is no content.
   *
   * @param source - the rows, and what each line shows now.
   * @param isAfterCommand - whether a command published the page last. It has taken every state away, so the ones that are
   *   shown again came back with the read they are from.
   * @returns the time, in milliseconds since 1970; 0 when no line has a state that was ever read.
   */
  findNewestChange({ linkedPages, rows }: LinkedPageSource, isAfterCommand: boolean): number {
    const changes = rows.linkedPages.map(({ id, readAt }) => {
      const shown = linkedPages.get(id);
      return shown === undefined ? 0 : findChange(shown, isAfterCommand ? readAt : null);
    });
    return Math.max(0, ...changes);
  }
}

/** @returns when a line began to show what it shows, or came back with a read; 0 when it has no state that was ever read. */
function findChange({ sinceMs, state }: ILinkedPageShown, returnedAtMs: number | null): number {
  if (state === null || sinceMs === null) return 0;
  return state === LinkedPageState.unknown
    ? sinceMs + linkedPageLimits.unknownAfterMs
    : Math.max(sinceMs, returnedAtMs ?? 0);
}
