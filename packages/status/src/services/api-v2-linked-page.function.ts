import { apiV2Indicators } from '../constants/api-v2-indicators.constant.js';
import { linkedPageComponentStatuses } from '../constants/linked-page-component-statuses.constant.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ApiV2LinkedStatus } from '../interfaces/i-api-v2-linked-page.js';
import type { IApiV2Status } from '../interfaces/i-api-v2-status.js';
import type { IApiV2Summary } from '../interfaces/i-api-v2-summary.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { TimeWriter } from './offset-time.function.js';

/** The word of each state in `/api/v2` (F50, hub design H3.3). */
const linkedStatuses: Readonly<Record<LinkedPageState, ApiV2LinkedStatus>> = {
  ...linkedPageComponentStatuses,
  [LinkedPageState.openIncident]: 'open_incident',
  [LinkedPageState.unknown]: 'unknown',
};

/** What `status.description` says of a page that has links and nothing else. */
const statelessDescription = 'This page has no state of its own.';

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
      status: state === null ? null : linkedStatuses[state],
      since: sinceMs === null ? null : writeTime(sinceMs),
    })),
  };
}

/**
 * Maps the status of the page as a whole.
 *
 * @param model - the public model.
 * @returns the status. A page that has only links, none of which is read, says so in place of claiming that all is well.
 */
export function mapPageStatus({
  components,
  linkedPages,
  overallStatus,
}: Pick<ISiteModel, 'components' | 'linkedPages' | 'overallStatus'>): IApiV2Status {
  const isStateless =
    components.length === 0 &&
    linkedPages.length > 0 &&
    linkedPages.every(({ state }) => state === null);
  return {
    indicator: apiV2Indicators[overallStatus],
    description: isStateless ? statelessDescription : overallStatus,
  };
}
