import {
  ComponentStatus,
  type IComponent,
  type IIncidentClaim,
  pageWords,
  SignalState,
} from '@stainlex/status';

import { homeWords } from '../constants/home-words.constant.js';
import type { ICheckChoice } from '../interfaces/i-check-choice.js';
import type { IFailingSignalRow } from '../interfaces/i-failing-signal-row.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IHomeView } from '../interfaces/i-home-view.js';
import { toComponentPath } from './component-facts.function.js';
import { renderTroubleRow } from './home-trouble-row.function.js';
import { renderMark } from './incident-preview.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { wrong: words } = homeWords;

/** Finds the components whose checks fail while nothing that is open tells readers of it (F50, design part 2 §9.1). */
export class HomeCheckTroubleService {
  /** @param parts - what Home is built from. */
  constructor(private readonly parts: Pick<IHomeScreenParts, 'monitorViews' | 'reader'>) {}

  /**
   * Lists them.
   *
   * @param view - who looks, and the page.
   * @returns a row for each, the one that began first first.
   */
  async listTroubles(view: IHomeView): Promise<SafeHtml[]> {
    const rows = await this.parts.reader.readAll<IFailingSignalRow>({
      sql: `SELECT signal.componentId, COALESCE(signal.failingSince, ?3) AS failingSince
  FROM signal JOIN component ON component.id = signal.componentId
  WHERE component.pageId = ?1 AND component.archivedAt IS NULL AND signal.state = ?2
  ORDER BY failingSince, signal.componentId`,
      values: [view.page.id, SignalState.failing, view.nowMs],
    });
    const untold = rows.filter(({ componentId }) => !view.claims.some(isTelling(componentId)));
    if (untold.length === 0) return [];
    const { choices } = await this.parts.monitorViews.readView(view.page);
    return untold.flatMap(({ componentId, failingSince }) => {
      const component = view.components.find(({ id }) => id === componentId);
      if (component === undefined) return [];
      const since = formatClockBeside(failingSince, view.nowMs, view.zone.zoneId);
      return [renderFailing(component, choices, since)];
    });
  }
}

/** @returns what tells whether something that is open says that a component is not well. */
function isTelling(componentId: string): (claim: IIncidentClaim) => boolean {
  return (claim) =>
    claim.componentId === componentId && claim.status !== ComponentStatus.operational;
}

function renderFailing(
  component: IComponent,
  choices: readonly ICheckChoice[],
  since: string,
): SafeHtml {
  const own = choices.filter(({ watched }) =>
    watched.some(({ componentId }) => componentId === component.id),
  );
  const failingCount = own.filter(({ standing }) => standing.isFailing).length;
  // A check that fails every other run may have passed just now.
  const checks =
    failingCount === 0
      ? words.failingOften(since)
      : words.failingChecks(failingCount, own.length, since);
  const page = words.pageStillSays(pageWords.statuses[component.shownStatus].label);
  const title = safeHtml`<a class="row-title" href="${toComponentPath(component)}">${component.name}</a>`;
  return renderTroubleRow(title, `${checks} ${page}`, renderMark('partial', words.checksFailing));
}
