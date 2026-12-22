import type { runnerEnvironmentVariables } from '../constants/runner-environment.constant.js';
import type { ID1Database } from './i-d1-database.js';
import type { IR2Bucket } from './i-r2-bucket.js';

/**
 * The `env` a Cloudflare Worker's `scheduled` handler receives (F48, M16 appendix §A.4 and §D.2, facts G10 and G13):
 * the D1 and R2 bindings `wrangler.toml` names, and every `[vars]` value and secret as a string.
 *
 * @remarks
 * The bindings are optional because a `wrangler.toml` may leave one out; the entry checks for them before a run.
 */
export interface IMonitorWorkerEnv {
  /** The D1 database of the state and the run lease. */
  readonly [runnerEnvironmentVariables.stateDatabase]?: ID1Database;
  /** The R2 bucket of the reports. */
  readonly [runnerEnvironmentVariables.reportBucket]?: IR2Bucket;
  /** The R2 bucket of the run history (M17 appendix §C.1); left out, no history is kept. */
  readonly [runnerEnvironmentVariables.historyBucket]?: IR2Bucket;
  /** A `[vars]` value or a secret, or another binding the deploy adds. */
  readonly [name: string]: string | ID1Database | IR2Bucket | undefined;
}
