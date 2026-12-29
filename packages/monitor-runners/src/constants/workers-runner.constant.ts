import { runnerEnvironmentVariables } from './runner-environment.constant.js';

/**
 * Where the Workers runner keeps its state (F48, M16 appendix §C.1): the one row of the `_stainlex_monitor_state` table of the D1
 * binding.
 *
 * @remarks
 * The D1 store ignores its path; this one only names the state in a diagnostic. A binding does not know its
 * database's name, so the path names the binding.
 */
export const workersStatePath = `d1://${runnerEnvironmentVariables.stateDatabase}/_stainlex_monitor_state`;

/**
 * The history value a Workers run carries when the R2 history binding is bound (F48 M17, appendix §C.1): the R2 store
 * keeps the history at the bucket's root and ignores the value, which only names the history in a diagnostic. A
 * binding does not know its bucket's name, so the value names the binding.
 */
export const workersHistoryLocation = `r2://${runnerEnvironmentVariables.historyBucket}`;

/**
 * The `STAINLEX_MONITOR_HISTORY` value that keeps a Workers run's history in the D1 binding the state already uses
 * (F48 M17, appendix §C.2), in the form `workersStatePath` names that binding. The D1 store ignores it beyond that.
 */
export const workersD1HistoryLocation = `d1://${runnerEnvironmentVariables.stateDatabase}`;

/**
 * The most checks a Workers run executes at once. A Worker may have six requests waiting for their answer, and the rest
 * queue, so more checks at once would count that wait as a slow or a dead service
 * (https://developers.cloudflare.com/workers/platform/limits/, retrieved 2026-12-29). Four leaves room for the run's own
 * storage calls.
 */
export const workersMonitorConcurrency = 4;

/**
 * How long Cloudflare lets one cron run take, in milliseconds: 15 minutes of wall time
 * (https://developers.cloudflare.com/workers/platform/limits/, `wiki/99-method/raw/12-serverless-runner-facts.md`).
 */
export const workersHostTimeLimitMs = 900_000;
