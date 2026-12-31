import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { ISourceApi } from '../interfaces/i-source-api.js';
import type { IStatuspageList } from '../interfaces/i-statuspage-list.js';

/** How Statuspage's API is called (F50, design part 3 §13; raw 15 §10, raw 18). */
export const statuspageApi: ISourceApi = {
  source: ImportSource.statuspage,
  /** The one host that an import calls. It stands here and nowhere else, so that no setting can send the key away (X-7). */
  baseUrl: 'https://api.statuspage.io/v1',
  userAgent: 'stainlex-status',
  toAuthorization: (apiKey) => `OAuth ${apiKey}`,
  /**
   * From one request to the next. The limit is 60 requests in any 60 seconds; at one second sharp, the seconds of the network
   * would sometimes put 61 into them.
   */
  intervalMs: 1_100,
  /** How long an answer may take. A list of subscribers took 55 seconds once. It is shorter than a lease. */
  timeoutMs: 100_000,
  /** The statuses that mean too many requests. */
  busyStatuses: [420, 429],
  /** After too many requests: the whole time over which they count. */
  busyWaitMs: 60_000,
  /** After no answer, or a failure of the server. */
  failureWaitMs: 10_000,
  /** How often one thing is asked for before the import stops. */
  triesAtMost: 5,
  /** The most rows it gives at once. */
  pageSize: 100,
};

/** The lists of people are asked for in this order: in the usual one the answer took a minute, and new ones come at the end. */
const oldestFirst = 'sort_field=created_at&sort_direction=asc';

/**
 * What is read of an account, in this order (raw 18 §4).
 *
 * @remarks
 * The page comes first, since its time zone says which days are over, and the counts of the subscribers after their lists, so
 * that both can be compared. People who never confirmed are only counted: they are not carried over, so nobody needs their
 * addresses.
 */
export const statuspageLists: readonly IStatuspageList[] = [
  { kind: ImportItemKind.page, path: '', paging: null },
  {
    kind: ImportItemKind.component,
    path: '/components',
    paging: { sizeName: 'per_page', firstPage: 1 },
  },
  {
    kind: ImportItemKind.componentGroup,
    path: '/component-groups',
    paging: { sizeName: 'per_page', firstPage: 1 },
  },
  {
    kind: ImportItemKind.incident,
    path: '/incidents',
    paging: { sizeName: 'limit', firstPage: 1 },
  },
  {
    kind: ImportItemKind.template,
    path: '/incident_templates',
    paging: { sizeName: 'per_page', firstPage: 1 },
  },
  {
    kind: ImportItemKind.metric,
    path: '/metrics',
    paging: { sizeName: 'per_page', firstPage: 1 },
  },
  {
    kind: ImportItemKind.activeSubscriber,
    path: `/subscribers?state=active&${oldestFirst}`,
    paging: { sizeName: 'limit', firstPage: 0 },
  },
  {
    kind: ImportItemKind.quarantinedSubscriber,
    path: `/subscribers?state=quarantined&${oldestFirst}`,
    paging: { sizeName: 'limit', firstPage: 0 },
  },
  {
    kind: ImportItemKind.unsubscribed,
    path: '/subscribers/unsubscribed',
    paging: { sizeName: 'per_page', firstPage: 1 },
  },
  {
    kind: ImportItemKind.subscriberCounts,
    path: '/subscribers/histogram_by_state',
    paging: null,
  },
];
