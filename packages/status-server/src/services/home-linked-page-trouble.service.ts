import { LinkedPageState, LinkedPageStateService, type PageState } from '@stainlex/status';

import { linkedPageReading } from '../constants/linked-page-reading.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IHomeView } from '../interfaces/i-home-view.js';
import { renderTroubleRow } from './home-trouble-row.function.js';
import { renderMark } from './incident-preview.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { listReadPages } from './list-read-pages.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** The marks of the states that Home names, the worst first. */
const markByState: ReadonlyMap<LinkedPageState, PageState> = new Map([
  [LinkedPageState.majorOutage, 'major'],
  [LinkedPageState.partialOutage, 'partial'],
  [LinkedPageState.degraded, 'degraded'],
  [LinkedPageState.openIncident, 'degraded'],
  [LinkedPageState.unknown, 'unknown'],
]);

/** The states that Home names, the worst first. */
const namedStates = [...markByState.keys()];

/** Finds the listed status pages that are in trouble or silent, for Home (F50, hub design H3.4 and H12). */
export class HomeLinkedPageTroubleService {
  /** @param parts - what Home is built from. */
  constructor(private readonly parts: Pick<IHomeScreenParts, 'content' | 'clock'>) {}

  /**
   * Lists them.
   *
   * @param view - who looks, and the page.
   * @returns a row for each, the worst first, and one for the rest when there are many. A line that was added just now and never
   *   tried is not among them.
   */
  async listTroubles(view: IHomeView): Promise<SafeHtml[]> {
    const states = new LinkedPageStateService(this.parts.clock);
    const listed = await listReadPages(this.parts.content.linkedPages, view.page.id);
    const troubles = listed
      .filter(({ read }) => read !== undefined)
      .map(({ line, read }) => ({ line, read, shown: states.resolve(true, read) }));
    const rows = namedStates.flatMap((state) =>
      troubles
        .filter(({ shown }) => shown.state === state)
        .map(({ line, read, shown }) => {
          const problem = state === LinkedPageState.unknown ? (read?.problem ?? '') : '';
          const text = `${describeSince(state, shown.sinceMs, view)} ${problem}`.trim();
          return renderRow(line.name, text, state);
        }),
    );
    const restCount = rows.length - linkedPageReading.namedAtMost;
    return restCount <= 0
      ? rows
      : [
          ...rows.slice(0, linkedPageReading.namedAtMost),
          renderRow(
            linkedPageWords.othersTitle,
            linkedPageWords.andMore(restCount),
            LinkedPageState.unknown,
          ),
        ];
  }
}

/** @returns since when a page has a state, or gives none. */
function describeSince(
  state: LinkedPageState,
  sinceMs: number | null,
  { nowMs, zone }: IHomeView,
): string {
  if (sinceMs === null) return linkedPageWords.neverRead;
  const time = formatClockBeside(sinceMs, nowMs, zone.zoneId);
  return state === LinkedPageState.unknown
    ? linkedPageWords.silentSince(time)
    : linkedPageWords.saysSince(time);
}

function renderRow(title: string, text: string, state: LinkedPageState): SafeHtml {
  const mark = renderMark(markByState.get(state) ?? 'unknown', linkedPageWords.states[state]);
  return renderTroubleRow(safeHtml`<span class="row-title">${title}</span>`, text, mark);
}
