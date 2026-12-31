import { NoticeSubjectKind } from '../enums/notice-subject-kind.enum.js';
import { SubscriberState } from '../enums/subscriber-state.enum.js';
import type { IRetentionRule } from '../interfaces/i-retention-rule.js';

const dayMs = 24 * 3_600_000;

/** How long it is known who was told what. */
const deliveryKeptMs = 30 * dayMs;

/** How long what an import read may be used. It holds people's addresses. */
export const importKeptMs = 7 * dayMs;

/**
 * The rows that go when they are old, and when (F50, design part 3 §16.4). All others stay.
 *
 * @remarks
 * The spec of the clean-up lists the tables from the schema, so a new table fails it until somebody has decided: a rule
 * here, or a reason there. A table of the page's content never gets one: what was public stays for ever.
 */
export const retentionRules = {
  session: { table: 'session', keyColumn: 'tokenHash', timeColumn: 'expiresAt', keptMs: 0 },
  signInAttempt: {
    ...{ table: 'signInAttempt', keyColumn: 'tokenHash', timeColumn: 'expiresAt', keptMs: 0 },
  },
  /** The hashed addresses of the abuse limits. No limit counts for longer than a day. */
  rateCount: {
    ...{ table: 'rateCount', keyColumn: 'bucket', timeColumn: 'windowStart', keptMs: dayMs },
  },
  /** Whoever never confirmed: perhaps somebody else typed their address. */
  unconfirmedSubscriber: {
    ...{ table: 'subscriber', keyColumn: 'id', timeColumn: 'createdAt', keptMs: 7 * dayMs },
    onlyWhere: { column: 'state', value: SubscriberState.unconfirmed },
  },
  quarantinedSubscriber: {
    ...{ table: 'subscriber', keyColumn: 'id', timeColumn: 'quarantinedAt', keptMs: 90 * dayMs },
    onlyWhere: { column: 'state', value: SubscriberState.quarantined },
  },
  /** A notice about one subscription says of one person what a delivery says. All others stay for their counts. */
  subscriberNotice: {
    ...{ table: 'notice', keyColumn: 'id', timeColumn: 'createdAt', keptMs: deliveryKeptMs },
    onlyWhere: { column: 'subjectKind', value: NoticeSubjectKind.subscriber },
  },
  /** By the time of its notice, and only once the notice has the counts. */
  delivery: {
    ...{ table: 'delivery', keyColumn: 'noticeId', timeColumn: 'createdAt' },
    keptMs: deliveryKeptMs,
  },
  /** What an import read: it goes as a whole, once its first row is so old. */
  importItem: {
    ...{ table: 'importItem', keyColumn: 'importId', timeColumn: 'readAt', keptMs: importKeptMs },
  },
  /** Only by `OutsideWriteService.deleteOldChanges`, which keeps the lines that something still goes by. */
  change: { table: 'change', keyColumn: 'id', timeColumn: 'at', keptMs: 400 * dayMs },
} as const satisfies Readonly<Record<string, IRetentionRule>>;

/** The most rows of one rule that go at once, so that nobody waits for the clean-up. */
export const retentionBatchSize = 500;
