import { alertClaimSeqDigits } from '../constants/quorum.constant.js';
import { historyKeyRoot } from '../constants/run-history.constant.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';

/**
 * The start time as a key segment: the ISO time with every `:` as `-`, as run report names are, so a key is a valid
 * file name on every OS and keys sort by time.
 */
function toKeyTime(startedAt: string): string {
  return startedAt.replaceAll(':', '-');
}

/**
 * The prefix of one location's run records (F48 M17, appendix §C.1): its day folders sit directly below it.
 *
 * @param location - the location.
 * @returns `history/runs/<location>/`.
 */
export function toRunDayPrefix(location: string): string {
  return `${historyKeyRoot}/runs/${location}/`;
}

/**
 * The key of a run record (appendix §C.1).
 *
 * @param record - the record.
 * @returns `history/runs/<location>/<yyyy-mm-dd>/<startedAt>-<runId>.json`, the day being the UTC day it started.
 */
export function toRunRecordKey(record: IRunHistoryRecord): string {
  const day = record.startedAt.slice(0, 10);
  return `${toRunDayPrefix(record.location)}${day}/${toKeyTime(record.startedAt)}-${record.runId}.json`;
}

/**
 * The prefix of one location's failure details (appendix §C.1): a folder per check sits directly below it.
 *
 * @param location - the location.
 * @returns `history/failures/<location>/`.
 */
export function toFailureLocationPrefix(location: string): string {
  return `${historyKeyRoot}/failures/${location}/`;
}

/**
 * The prefix of a check's failure details at one location (appendix §C.1).
 *
 * @param location - the location.
 * @param check - the check's name.
 * @returns `history/failures/<location>/<check>/`.
 */
export function toFailureDetailPrefix(location: string, check: string): string {
  return `${toFailureLocationPrefix(location)}${check}/`;
}

/**
 * The key of a failure detail (appendix §C.1).
 *
 * @param detail - the detail.
 * @returns `history/failures/<location>/<check>/<startedAt>-<runId>.json`.
 */
export function toFailureDetailKey(detail: IRunFailureDetail): string {
  const prefix = toFailureDetailPrefix(detail.location, detail.check.name);
  return `${prefix}${toKeyTime(detail.startedAt)}-${detail.runId}.json`;
}

/**
 * The prefix every location's summary sits under (appendix §C.1).
 *
 * @returns `history/summary/`.
 */
export function toSummaryPrefix(): string {
  return `${historyKeyRoot}/summary/`;
}

/**
 * The key of one location's summary (appendix §C.1).
 *
 * @param location - the location.
 * @returns `history/summary/<location>.json`.
 */
export function toSummaryKey(location: string): string {
  return `${toSummaryPrefix()}${location}.json`;
}

/**
 * The prefix every check's quorum claims sit under (appendix §C.3): a folder per check directly below it.
 *
 * @returns `history/claims/`.
 */
export function toClaimsPrefix(): string {
  return `${historyKeyRoot}/claims/`;
}

/**
 * The prefix of a check's quorum claims (appendix §C.3).
 *
 * @param check - the check's name.
 * @returns `history/claims/<check>/`.
 */
export function toClaimPrefix(check: string): string {
  return `${toClaimsPrefix()}${check}/`;
}

/**
 * The key of a quorum claim (appendix §C.3): its `seq` zero-padded, so a check's claims sort oldest first.
 *
 * @param claim - the claim.
 * @returns `history/claims/<check>/<seq>.json`, `seq` padded to `alertClaimSeqDigits` digits.
 */
export function toClaimKey(claim: IAlertClaim): string {
  return `${toClaimPrefix(claim.check)}${String(claim.seq).padStart(alertClaimSeqDigits, '0')}.json`;
}

/**
 * The prefix every location's status feed sits under (F50, appendix 2 §G).
 *
 * @returns `history/feed/`.
 */
export function toStatusFeedPrefix(): string {
  return `${historyKeyRoot}/feed/`;
}

/**
 * The prefix of one location's daily files (F50, appendix 2 §G): one file a UTC day sits directly below it.
 *
 * @param location - the location.
 * @returns `history/days/<location>/`.
 */
export function toCheckDayPrefix(location: string): string {
  return `${historyKeyRoot}/days/${location}/`;
}

/**
 * The key of one location's daily file (F50, appendix 2 §G).
 *
 * @param location - the location.
 * @param date - the UTC day, `yyyy-mm-dd`.
 * @returns `history/days/<location>/<yyyy-mm-dd>.json`.
 */
export function toCheckDayKey(location: string, date: string): string {
  return `${toCheckDayPrefix(location)}${date}.json`;
}

/**
 * The key of one location's status feed (F50, appendix 2 §G).
 *
 * @param location - the location.
 * @returns `history/feed/<location>.json`.
 */
export function toStatusFeedKey(location: string): string {
  return `${toStatusFeedPrefix()}${location}.json`;
}
