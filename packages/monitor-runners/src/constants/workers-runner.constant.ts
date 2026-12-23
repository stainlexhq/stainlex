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
