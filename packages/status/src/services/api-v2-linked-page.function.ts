import { apiV2Indicators } from '../constants/api-v2-indicators.constant.js';
import { linkedPageComponentStatuses } from '../constants/linked-page-component-statuses.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ApiV2LinkedStatus } from '../interfaces/i-api-v2-linked-page.js';
import type { IApiV2Status } from '../interfaces/i-api-v2-status.js';
import type { IApiV2Summary } from '../interfaces/i-api-v2-summary.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { isHub } from './is-hub.function.js';
import type { TimeWriter } from './offset-time.function.js';

/** The word of each state in `/api/v2` (F50, hub design H3.3). */
const linkedStatuses: Readonly<Record<LinkedPageState, ApiV2LinkedStatus>> = {
  ...linkedPageComponentStatuses,
  [LinkedPageState.openIncident]: 'open_incident',
  [LinkedPageState.unknown]: 'unknown',
};

/** @returns the word of a state in `/api/v2`; `null` for a link without a state. */
export function toApiV2LinkedStatus(state: LinkedPageState | null): ApiV2LinkedStatus | null {
  return state === null ? null : linkedStatuses[state];
}

/**
 * Maps the list of other status pages for `summary.json` (F50, hub design H3.3).
 *
 * @param model - the public model.
 * @param writeTime - writes a time.
 * @returns the key with the list; nothing for a page without one, whose file stays as Statuspage's.
 */
export function mapLinkedPages(
  { linkedPages }: Pick<ISiteModel, 'linkedPages'>,
  writeTime: TimeWriter,
): Pick<IApiV2Summary, 'linked_pages'> {
  if (linkedPages.length === 0) return {};
  return {
    linked_pages: linkedPages.map(({ groupName, id, name, sinceMs, state, url }) => ({
      ...{ id, name, group: groupName, url },
      status: toApiV2LinkedStatus(state),
      since: sinceMs === null ? null : writeTime(sinceMs),
    })),
  };
}

/**
 * Maps the status of the page as a whole.
 *
 * @param model - the public model.
 * @param headline - what the page says first, as plain text.
 * @returns the status. A hub is described by its headline, since Statuspage's sentences are about components; one that has only
 *   links, none of which is read, says so in place of claiming that all is well.
 */
export function mapPageStatus(model: ISiteModel, headline: string): IApiV2Status {
  const { linkedPages, overallStatus } = model;
  const indicator = apiV2Indicators[overallStatus];
  if (!isHub(model)) return { indicator, description: overallStatus };
  const isStateless = linkedPages.every(({ state }) => state === null);
  return {
    indicator,
    description: isStateless ? linkedPageWords.headline.noOwnState : headline,
  };
}
