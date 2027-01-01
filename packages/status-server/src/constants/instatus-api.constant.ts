import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IInstatusList } from '../interfaces/i-instatus-list.js';
import type { ISourceApi } from '../interfaces/i-source-api.js';

/** How Instatus's API is called (F50, task 1908; raw 19 §1, raw 20 §2). */
export const instatusApi: ISourceApi = {
  source: ImportSource.instatus,
  /** The one host that an import calls. It stands here and nowhere else, so that no setting can send the key away (X-7). */
  baseUrl: 'https://api.instatus.com',
  userAgent: 'stainlex-status',
  toAuthorization: (apiKey) => `Bearer ${apiKey}`,
  /**
   * From one request to the next. Each address takes 100 requests in five minutes, which is one in three seconds; the rest is for
   * what the network makes of it. All addresses go by this one pace. The subscribers take only 45 (raw 23 §2): there the import waits once
   * the answer says that none is left.
   */
  intervalMs: 3_100,
  /** How long an answer may take. It is shorter than a lease. */
  timeoutMs: 100_000,
  /** The statuses that mean too many requests. */
  busyStatuses: [429],
  /** After too many requests, when the answer does not say for how long: the whole time over which they count. */
  busyWaitMs: 300_000,
  /** After no answer, or a failure of the server. */
  failureWaitMs: 10_000,
  /** How often one thing is asked for before the import stops. */
  triesAtMost: 5,
  /** The most rows it gives at once. */
  pageSize: 100,
};

/** Where the pages of an account and their settings are. No address gives one page alone. */
export const instatusPagesPath = '/v2/pages';

/**
 * What is read of a page, in this order, only at addresses that a real account was seen to answer (raw 20 and 21).
 *
 * @remarks
 * - The outages come before the components, since they say since when a component is down, and the maintenances after the incidents,
 *   whose rows are of the same kind (`ImportStagingService.forgetOld`).
 * - The versions are mixed: the documented `/v2` of the maintenances is refused.
 * - A key whose role may not read one of the last three can still bring the rest over. Without one of the others the page would say
 *   something wrong.
 */
export const instatusLists: readonly IInstatusList[] = [
  { kind: ImportItemKind.outage, version: 'v1', name: 'outages', isOptional: false },
  { kind: ImportItemKind.component, version: 'v2', name: 'components', isOptional: false },
  { kind: ImportItemKind.incident, version: 'v1', name: 'incidents', isOptional: false },
  { kind: ImportItemKind.maintenance, version: 'v1', name: 'maintenances', isOptional: false },
  { kind: ImportItemKind.template, version: 'v1', name: 'templates', isOptional: true },
  { kind: ImportItemKind.notice, version: 'v1', name: 'generic-notices', isOptional: true },
  { kind: ImportItemKind.metric, version: 'v1', name: 'metrics', isOptional: true },
];
