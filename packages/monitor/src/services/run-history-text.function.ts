import { historyLatencyBucketBoundsMs } from '../constants/run-history.constant.js';
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';

/** How many latency buckets a summary day holds: one per bound, plus one over the last. */
const latencyBucketCount = historyLatencyBucketBoundsMs.length + 1;

/** Whether a stored day holds the latency buckets the fold adds to. */
function isStoredDay(day: unknown): boolean {
  return (
    typeof day === 'object' &&
    day !== null &&
    'latencyBuckets' in day &&
    Array.isArray(day.latencyBuckets) &&
    day.latencyBuckets.length === latencyBucketCount
  );
}

/** Whether a value is a string. */
function isText(value: unknown): boolean {
  return typeof value === 'string';
}

/** Whether a value is a string, or `null`. */
function isTextOrNull(value: unknown): boolean {
  return value === null || isText(value);
}

/** The values of an enum, to test a stored value against. */
const deliveryEnumValues: Readonly<Record<string, readonly unknown[]>> = {
  kind: Object.values(AlertChannelKind),
  event: Object.values(AlertEventKind),
  status: Object.values(DeliveryStatus),
};

/** Whether a stored delivery holds the strings and enum values the dashboard prints. */
function isStoredDelivery(delivery: unknown): boolean {
  if (typeof delivery !== 'object' || delivery === null) {
    return false;
  }
  const isEnumsValid = Object.entries(deliveryEnumValues).every(([key, values]) =>
    values.includes(Reflect.get(delivery, key)),
  );
  return (
    isEnumsValid &&
    ['channel', 'startedAt', 'runId'].every((key) => isText(Reflect.get(delivery, key))) &&
    ['reason', 'claimedBy'].every((key) => isTextOrNull(Reflect.get(delivery, key)))
  );
}

/** Whether a stored check's optional `deliveries` is absent or a list of valid deliveries (ruling R29). */
function hasValidDeliveries(check: object): boolean {
  const deliveries: unknown = Reflect.get(check, 'deliveries');
  return (
    deliveries === undefined || (Array.isArray(deliveries) && deliveries.every(isStoredDelivery))
  );
}

/** Whether a stored check's optional facts (ruling R35) are absent or of the right type. */
function hasValidFacts(check: object): boolean {
  const alerts: unknown = Reflect.get(check, 'alerts');
  return (
    ['file', 'description', 'schedule'].every((key) => {
      const value: unknown = Reflect.get(check, key);
      return value === undefined || isText(value);
    }) &&
    (alerts === undefined || (Array.isArray(alerts) && alerts.every(isText)))
  );
}

/** Whether a stored check's optional `lastClaimSeq` is absent or a claim's `seq`, which the quorum compares. */
function hasValidClaimSeq(check: object): boolean {
  const seq: unknown = Reflect.get(check, 'lastClaimSeq');
  return seq === undefined || isClaimSeq(seq);
}

/** Whether a stored check summary holds the lists the fold reads. */
function hasStoredLists(check: unknown): check is object {
  return (
    typeof check === 'object' &&
    check !== null &&
    'recent' in check &&
    Array.isArray(check.recent) &&
    'days' in check &&
    Array.isArray(check.days) &&
    check.days.every(isStoredDay)
  );
}

/** Whether a stored check summary holds the lists the fold reads, and valid optional deliveries and facts. */
function isStoredCheckSummary(check: unknown): boolean {
  return (
    hasStoredLists(check) &&
    hasValidDeliveries(check) &&
    hasValidFacts(check) &&
    hasValidClaimSeq(check)
  );
}

/** Whether a stored summary's optional facts about its days (F50) are absent or of the right type. */
function hasValidDayFacts(document: object): boolean {
  const keepDays: unknown = Reflect.get(document, 'keepDays');
  const daysUpdatedAt: unknown = Reflect.get(document, 'daysUpdatedAt');
  return (
    (keepDays === undefined || (Number.isInteger(keepDays) && Number(keepDays) >= 1)) &&
    (daysUpdatedAt === undefined || isText(daysUpdatedAt))
  );
}

/** Whether a parsed document is a version-1 summary whose lists the fold can read. */
function isRunHistorySummary(document: unknown): document is IRunHistorySummary {
  return (
    typeof document === 'object' &&
    document !== null &&
    'schemaVersion' in document &&
    document.schemaVersion === 1 &&
    'checks' in document &&
    Array.isArray(document.checks) &&
    document.checks.every(isStoredCheckSummary) &&
    hasValidDayFacts(document)
  );
}

/** Whether a parsed document is a failure detail naming its run and check. */
function isRunFailureDetail(document: unknown): document is IRunFailureDetail {
  return (
    typeof document === 'object' &&
    document !== null &&
    'runId' in document &&
    typeof document.runId === 'string' &&
    'check' in document &&
    typeof document.check === 'object' &&
    document.check !== null
  );
}

/** Whether a claim's `seq` is a whole number from 1. */
function isClaimSeq(seq: unknown): boolean {
  return typeof seq === 'number' && Number.isInteger(seq) && seq >= 1;
}

/** Whether a parsed document is a claim of the check it was read for, with the fields the quorum reads. */
function isAlertClaim(document: unknown, check: string): document is IAlertClaim {
  if (typeof document !== 'object' || document === null) {
    return false;
  }
  const lists = ['failingLocations', 'freshLocations'].map((key): unknown =>
    Reflect.get(document, key),
  );
  return (
    Reflect.get(document, 'check') === check &&
    isClaimSeq(Reflect.get(document, 'seq')) &&
    Object.values<unknown>(AlertClaimKind).includes(Reflect.get(document, 'kind')) &&
    ['location', 'claimedAt', 'runId'].every((key) => isText(Reflect.get(document, key))) &&
    lists.every((list) => Array.isArray(list) && list.every(isText))
  );
}

/**
 * Writes a history object as the bytes every store keeps (F48 M17, appendix §C.1): LF, two-space indent, keys in the
 * order the run history service builds them, so the file, S3, R2, Cloud Storage and D1 stores hold identical text.
 *
 * @param document - a run record, a failure detail, a summary or a quorum claim.
 * @returns the JSON text, ending in one line feed.
 */
export function toRunHistoryText(
  document: IRunHistoryRecord | IRunFailureDetail | IRunHistorySummary | IAlertClaim,
): string {
  return `${JSON.stringify(document, null, 2)}
`;
}

/**
 * Reads the text of a stored summary: parses it and checks its version, its location and the lists the fold reads.
 *
 * @param text - the stored text.
 * @param location - the location it was read for.
 * @returns the summary with no problem, or `null` with the problem; the problem names the cause, never the content.
 *   The revision is always `null` and `isAccessFailure` `false`: the caller sets the revision when its store has one.
 */
export function parseRunHistorySummaryText(text: string, location: string): IRunHistorySummaryRead {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    // The engine's message quotes part of the text, and a stored object's text never goes in a problem.
    return {
      summary: null,
      problem: 'it is not valid JSON',
      revision: null,
      isAccessFailure: false,
    };
  }
  if (!isRunHistorySummary(document)) {
    const problem = 'it does not match the run history summary format';
    return { summary: null, problem, revision: null, isAccessFailure: false };
  }
  if (document.location !== location) {
    const problem = `it is the summary of another location, ${document.location}`;
    return { summary: null, problem, revision: null, isAccessFailure: false };
  }
  return { summary: document, problem: null, revision: null, isAccessFailure: false };
}

/**
 * Reads the text of a stored failure detail.
 *
 * @param text - the stored text.
 * @returns the detail; `null` when the text is not a failure detail.
 */
export function parseRunFailureDetailText(text: string): IRunFailureDetail | null {
  try {
    const document: unknown = JSON.parse(text);
    return isRunFailureDetail(document) ? document : null;
  } catch {
    return null;
  }
}

/**
 * Reads the text of a stored quorum claim (appendix §C.3).
 *
 * @param text - the stored text.
 * @param check - the check it was read for.
 * @returns the claim; `null` when the text is not a claim of that check.
 */
export function parseAlertClaimText(text: string, check: string): IAlertClaim | null {
  try {
    const document: unknown = JSON.parse(text);
    return isAlertClaim(document, check) ? document : null;
  } catch {
    return null;
  }
}
