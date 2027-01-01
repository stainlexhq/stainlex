import {
  ComponentSignalService,
  type ISignUpSettings,
  type IStatusClockServices,
  mailRules,
  type PublishPassService,
  RetentionService,
  toSignUpSettings,
} from '@stainlex/status';

import { createBackupService } from './backup.module.js';
import { signUpDayBucket } from './constants/sign-up-rates.constant.js';
import { tickTimes } from './constants/tick-times.constant.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import type { ITickLoopOptions } from './interfaces/i-tick-loop-options.js';
import type { ITickPart } from './interfaces/i-tick-part.js';
import type { AdminHealthService } from './services/admin-health.service.js';
import { BackupPartService } from './services/backup-part.service.js';
import { ConflictTroubleService } from './services/conflict-trouble.service.js';
import { DeliveryHoldService } from './services/delivery-hold.service.js';
import { DeliveryLeaseService } from './services/delivery-lease.service.js';
import { DeliveryMailService } from './services/delivery-mail.service.js';
import { DeliveryOutcomeService } from './services/delivery-outcome.service.js';
import { DeliveryRateService } from './services/delivery-rate.service.js';
import { DeliverySenderService } from './services/delivery-sender.service.js';
import { DeliverySweepService } from './services/delivery-sweep.service.js';
import { DraftAlertService } from './services/draft-alert.service.js';
import { FeedPartService } from './services/feed-part.service.js';
import { FeedReaderService } from './services/feed-reader.service.js';
import { FeedSourceService } from './services/feed-source.service.js';
import { FeedTroubleService } from './services/feed-trouble.service.js';
import { HeartbeatService } from './services/heartbeat.service.js';
import { ImportQuestionPartService } from './services/import-question-part.service.js';
import type { LastBackupService } from './services/last-backup.service.js';
import { LeaveRecordService } from './services/leave-record.service.js';
import { LinkedPagePartService } from './services/linked-page-part.service.js';
import { LinkedPageReaderService } from './services/linked-page-reader.service.js';
import { LinkedPageTroubleService } from './services/linked-page-trouble.service.js';
import { MailPauseService } from './services/mail-pause.service.js';
import { MailTroubleService } from './services/mail-trouble.service.js';
import { PublishReportService } from './services/publish-report.service.js';
import { PublishingPartService } from './services/publishing-part.service.js';
import { toRateBucket } from './services/rate-limit.service.js';
import { RetentionPartService } from './services/retention-part.service.js';
import { SendSwitchService } from './services/send-switch.service.js';
import { toSignUpDayRate } from './services/sign-up-day-rate.function.js';
import { TickLoopService } from './services/tick-loop.service.js';
import { TickService } from './services/tick.service.js';
import { TimePartService } from './services/time-part.service.js';
import { WatchedPublishTarget } from './services/watched.publish-target.js';

/** @returns what sends the emails to subscribers; `null` while nobody can sign up. */
function createDeliverySender(
  { alerts, catchUpGate, publicUrl, reportFailure, store, subscriberMail = null }: ITickLoopOptions,
  { noticeRelease }: Pick<IStatusClockServices, 'noticeRelease'>,
  { clock, statusModule }: Pick<IStatusServerModuleParts, 'clock' | 'statusModule'>,
): DeliverySenderService | null {
  if (subscriberMail === null) return null;
  const { from, mailer, perSecond, smtpUrl, subscriberUrl } = subscriberMail;
  const pauses = new MailPauseService(store.reader, clock);
  return new DeliverySenderService({
    ...{ reader: store.reader, clock, noticeRelease, mailer, pauses, reportFailure },
    troubles: new MailTroubleService(store.reader, alerts),
    sendSwitch: new SendSwitchService(store.reader, { from, smtpUrl }),
    holds: new DeliveryHoldService(store.reader, catchUpGate),
    sweeps: new DeliverySweepService(store, clock),
    leases: new DeliveryLeaseService(store, clock, {
      bucket: toRateBucket(signUpDayBucket),
      rate: toSignUpDayRate(subscriberMail),
    }),
    pause: () => new Promise((resolve) => setTimeout(resolve, tickTimes.mailPollMs)),
    rate: new DeliveryRateService(perSecond, mailRules.connectionCount, clock),
    mails: new DeliveryMailService(store.reader, statusModule.createSubscriberMails(), {
      ...{ publicUrl, subscriberUrl },
    }),
    outcomes: new DeliveryOutcomeService(store, pauses, clock),
  });
}

/** @returns what deletes old rows. */
function createRetention(
  { store }: ITickLoopOptions,
  { clock }: Pick<IStatusServerModuleParts, 'clock'>,
): RetentionPartService {
  return new RetentionPartService(store.reader, new RetentionService(store, clock), clock);
}

/** @returns what asks the people of imported lists to confirm; none while no mail can go out. */
function createImportQuestions(
  { backups, store, subscriberMail = null }: ITickLoopOptions,
  { clock, random }: Pick<IStatusServerModuleParts, 'clock' | 'random'>,
): readonly ImportQuestionPartService[] {
  if (subscriberMail === null) return [];
  const sendSwitch = new SendSwitchService(store.reader, subscriberMail);
  const pauses = new MailPauseService(store.reader, clock);
  const files = backups?.files ?? null;
  return [new ImportQuestionPartService({ store, files, sendSwitch, pauses, clock, random })];
}

/** @returns where readers sign up, and the sender whose test email has to have passed; `undefined` while no mail can go out. */
function findSignUp({ subscriberMail = null }: ITickLoopOptions): ISignUpSettings | undefined {
  return subscriberMail === null
    ? undefined
    : toSignUpSettings({ subscriberUrl: subscriberMail.subscriberUrl, email: subscriberMail });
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

/** @returns what reads the listed status pages, for the tick. */
function createLinkedPagePart(
  { guardedFetch, store }: ITickLoopOptions,
  { clock, statusModule }: IStatusServerModuleParts,
): LinkedPagePartService {
  const { linkedPages } = statusModule.createContentServices(store);
  const pageReader = new LinkedPageReaderService(guardedFetch, clock);
  return new LinkedPagePartService(store, linkedPages, pageReader, clock);
}

/**
 * @returns what does nothing but tell the team: of listed status pages that give no state, and of changes made without the admin
 *   that did not fit.
 */
function createMessengers(
  { adminUrl, alerts, reportFailure, store }: ITickLoopOptions,
  { clock, statusModule }: IStatusServerModuleParts,
): ITickPart[] {
  const { emergencyConflicts, linkedPages } = statusModule.createContentServices(store);
  return [
    new LinkedPageTroubleService({
      ...{ store, linkedPages, alerts, clock, reportFailure },
      adminUrl: adminUrl ?? null,
    }),
    new ConflictTroubleService(emergencyConflicts, alerts),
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
  const { isEmergencyFile, store, target } = options;
  const clockServices = statusModule.createClockServices(store, options.catchUpGate);
  const adminUrl = options.adminUrl ?? null;
  const time = new TimePartService({
    ...{ reader: store.reader, alerts, reportFailure, clockServices, adminUrl },
  });
  const publishing = new PublishingPartService(
    store,
    {
      catchUp: options.restoreCatchUp,
      createPass: (pageId, noteAnswer, isHeld): PublishPassService =>
        statusModule.createPublishPass({
          ...{ store, isEmergencyFile, isHeld },
          target: new WatchedPublishTarget(target, noteAnswer),
          settings: { pageId, publicUrl, signUp: findSignUp(options), generator },
        }),
    },
    { clock, random },
    new PublishReportService(alerts, clock, adminUrl, reportFailure),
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
    leaves: new LeaveRecordService(store, options.backups?.files ?? null, clock),
  });
  const retention = createRetention(options, parts);
  const linkedPages = createLinkedPagePart(options, parts);
  const tickParts = [
    ...[linkedPages, publishing, feeds, time, backups, retention],
    ...createImportQuestions(options, parts),
  ];
  const ticks = new TickService(tickParts, {
    leases: store.leases,
    alerts,
    health,
    heartbeat: createHeartbeat(options),
    reportFailure,
  });
  const deliveries = createDeliverySender(options, clockServices, { clock, statusModule });
  return new TickLoopService(ticks, publishing, deliveries, createMessengers(options, parts));
}
