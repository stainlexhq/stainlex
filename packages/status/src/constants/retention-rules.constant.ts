import type { IRetentionRule } from '../interfaces/i-retention-rule.js';

const dayMs = 24 * 3_600_000;

/**
 * The tables whose old rows go, and when (F50, design part 3 §16.4). The rows of every other table stay.
 *
 * @remarks
 * The spec of the clean-up lists the tables from the schema, so a new table fails it until somebody has decided: a rule
 * here, or a reason there. A table of the page's content never gets one: what was public stays for ever.
 */
export const retentionRules = {
  session: { keyColumn: 'tokenHash', timeColumn: 'expiresAt', keptMs: 0 },
  signInAttempt: { keyColumn: 'tokenHash', timeColumn: 'expiresAt', keptMs: 0 },
  /** The hashed addresses of the abuse limits. No limit counts for longer than an hour. */
  rateCount: { keyColumn: 'bucket', timeColumn: 'windowStart', keptMs: dayMs },
  /** Only by `OutsideWriteService.deleteOldChanges`, which keeps the lines that something still goes by. */
  change: { keyColumn: 'id', timeColumn: 'at', keptMs: 400 * dayMs },
} as const satisfies Readonly<Record<string, IRetentionRule>>;

/** The most rows of one table that go at once, so that nobody waits for the clean-up. */
export const retentionBatchSize = 500;
