import {
  ComponentSignalService,
  type PublishPassService,
  RetentionService,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { createBackupService } from './backup.module.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import type { ITickLoopOptions } from './interfaces/i-tick-loop-options.js';
import type { ITickPart } from './interfaces/i-tick-part.js';
import type { AdminHealthService } from './services/admin-health.service.js';
import { BackupPartService } from './services/backup-part.service.js';
import { ConfirmMailPartService } from './services/confirm-mail-part.service.js';
import { DraftAlertService } from './services/draft-alert.service.js';
import { FeedPartService } from './services/feed-part.service.js';
import { FeedReaderService } from './services/feed-reader.service.js';
import { FeedSourceService } from './services/feed-source.service.js';
import { FeedTroubleService } from './services/feed-trouble.service.js';
import { HeartbeatService } from './services/heartbeat.service.js';
import type { LastBackupService } from './services/last-backup.service.js';
import { LinkedPagePartService } from './services/linked-page-part.service.js';
import { LinkedPageReaderService } from './services/linked-page-reader.service.js';
import { LinkedPageTroubleService } from './services/linked-page-trouble.service.js';
import { PublishingPartService } from './services/publishing-part.service.js';
import { RetentionPartService } from './services/retention-part.service.js';
import { TickLoopService } from './services/tick-loop.service.js';
import { TickService } from './services/tick.service.js';
import { TimePartService } from './services/time-part.service.js';

/** @returns what sends the mails to new subscribers; `null` while nobody can sign up. */
function createConfirmMails(
  { reportFailure, store, subscriberMail = null }: ITickLoopOptions,
  clock: IClock,
): ConfirmMailPartService | null {
  return subscriberMail === null
    ? null
    : new ConfirmMailPartService({ store, clock, reportFailure, ...subscriberMail });
}

/** @returns what tells a service outside that the server lives; `null` without an address. */
function createHeartbeat({
  alerts,
  heartbeatUrl,
  httpRequester,
  reportFailure,
}: ITickLoopOptions): HeartbeatService | null {
  return heartbeatUrl === undefined
    ? null
    : new HeartbeatService(heartbeatUrl, httpRequester, alerts, reportFailure);
}

/** @returns what reads the listed status pages, and what tells the team of those that give no state. */
function createLinkedPageParts(
  { adminUrl, alerts, guardedFetch, reportFailure, store }: ITickLoopOptions,
  { clock, statusModule }: IStatusServerModuleParts,
): readonly ITickPart[] {
  const { linkedPages } = statusModule.createContentServices(store);
  const pageReader = new LinkedPageReaderService(guardedFetch, clock);
  return [
    new LinkedPagePartService(store, linkedPages, pageReader, clock),
    new LinkedPageTroubleService({
      ...{ store, linkedPages, alerts, clock, reportFailure },
      adminUrl: adminUrl ?? null,
    }),
  ];
}

/**
 * Builds the work the server does by itself (F50, design part 1 §1). Every part of the tick joins the one list here.
 *
 * @param options - what the host sets.
 * @param health - learns when a tick finished.
 * @param lastBackup - learns when a backup was made.
 * @param parts - the page's rules, the clock and the randomness.
 * @returns the loop, not started yet.
 */
export function createTickLoop(
  options: ITickLoopOptions,
  health: AdminHealthService,
  lastBackup: LastBackupService,
  parts: IStatusServerModuleParts,
): TickLoopService {
  const { clock, random, statusModule } = parts;
  const { alerts, feedStores, generator, publicUrl, reportFailure } = options;
  const { isEmergencyFile, store, subscriberUrl, target } = options;
  const clockServices = statusModule.createClockServices(store, options.catchUpGate);
  const adminUrl = options.adminUrl ?? null;
  const time = new TimePartService({
    ...{ reader: store.reader, alerts, reportFailure, clockServices, adminUrl },
  });
  const publishing = new PublishingPartService(
    store,
    {
      catchUp: options.restoreCatchUp,
      createPass: (pageId): PublishPassService =>
        statusModule.createPublishPass({
          ...{ store, target, isEmergencyFile },
          settings: { pageId, publicUrl, subscriberUrl, generator },
        }),
    },
    { clock, random },
    { alerts, conflicts: statusModule.createContentServices(store).emergencyConflicts },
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
  const backups = new BackupPartService({
    ...{ reader: store.reader, lastBackup, clock, reportFailure },
    backups: options.backups === null ? null : createBackupService(options.backups, clock),
  });
  const retention = new RetentionPartService(
    store.reader,
    new RetentionService(store, clock),
    clock,
  );
  const linkedPageParts = createLinkedPageParts(options, parts);
  const tickParts = [...linkedPageParts, publishing, feeds, time, backups, retention];
  const ticks = new TickService(tickParts, {
    leases: store.leases,
    alerts,
    health,
    heartbeat: createHeartbeat(options),
    reportFailure,
  });
  const confirmMails = createConfirmMails(options, clock);
  return new TickLoopService(ticks, publishing, confirmMails);
}
