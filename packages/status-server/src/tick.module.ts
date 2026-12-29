import { ComponentSignalService } from '@stainlex/status';

import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import type { ITickLoopOptions } from './interfaces/i-tick-loop-options.js';
import type { AdminHealthService } from './services/admin-health.service.js';
import { DraftAlertService } from './services/draft-alert.service.js';
import { FeedPartService } from './services/feed-part.service.js';
import { FeedReaderService } from './services/feed-reader.service.js';
import { FeedSourceService } from './services/feed-source.service.js';
import { FeedTroubleService } from './services/feed-trouble.service.js';
import { HeartbeatService } from './services/heartbeat.service.js';
import { PublishingPartService } from './services/publishing-part.service.js';
import { TickLoopService } from './services/tick-loop.service.js';
import { TickService } from './services/tick.service.js';
import { TimePartService } from './services/time-part.service.js';

/**
 * Builds the work the server does by itself (F50, design part 1 §1). Every part of the tick joins the one list here.
 *
 * @param options - what the host sets.
 * @param health - learns when a tick finished.
 * @param parts - the page's rules, the clock and the randomness.
 * @returns the loop, not started yet.
 */
export function createTickLoop(
  options: ITickLoopOptions,
  health: AdminHealthService,
  { clock, random, statusModule }: IStatusServerModuleParts,
): TickLoopService {
  const { alerts, feedStores, generator, heartbeatUrl, publicUrl, reportFailure, store, target } =
    options;
  const clockServices = statusModule.createClockServices(store, options.catchUpGate);
  const adminUrl = options.adminUrl ?? null;
  const time = new TimePartService({
    ...{ reader: store.reader, alerts, reportFailure, clockServices, adminUrl },
  });
  const publishing = new PublishingPartService(
    store,
    (pageId) =>
      statusModule.createPublishPass({ store, target, settings: { pageId, publicUrl, generator } }),
    clock,
    random,
  );
  const feeds = new FeedPartService({
    reader: store.reader,
    feeds: new FeedReaderService(feedStores),
    sources: new FeedSourceService(store, clock),
    signals: new ComponentSignalService(store, clock),
    drafts: clockServices.drafts,
    draftAlerts: new DraftAlertService({ alerts, adminUrl, clockServices }),
    troubles: new FeedTroubleService(clock),
    alerts,
  });
  const heartbeat =
    heartbeatUrl === undefined
      ? null
      : new HeartbeatService(heartbeatUrl, options.httpRequester, alerts, reportFailure);
  const ticks = new TickService([publishing, feeds, time], {
    leases: store.leases,
    alerts,
    health,
    heartbeat,
    reportFailure,
  });
  return new TickLoopService(ticks, publishing);
}
