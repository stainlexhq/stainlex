/**
 * The variables the serverless runners read, by role (F48, M16 appendix §D): the one copy the Lambda, Workers and
 * Cloud Run entries and the deploy templates name them from.
 *
 * @remarks
 * The names are the appendix's, "names to confirm". `environment` is the user's ruling of 2026-12-12: one optional
 * named environment for every check of the deploy, as `--env` is on the CLI; unset, each check uses its own.
 */
export const runnerEnvironmentVariables = {
  /** Lambda: the S3 bucket that holds the state and the reports (D.1). */
  bucket: 'STAINLEX_MONITOR_BUCKET',
  /** Lambda: the Deno binary in the layer, set only when the bundle has scripts (D.1). */
  denoToolchain: 'STAINLEX_TOOLCHAIN_DENO',
  /** Workers: the D1 binding that holds the state and the lease (D.2). */
  stateDatabase: 'STAINLEX_MONITOR_DB',
  /** Workers: the R2 binding that holds the reports (D.2). */
  reportBucket: 'STAINLEX_MONITOR_REPORT_BUCKET',
  /** Workers: the R2 bucket's own name, a `[vars]` value the Slack card shows; unset, the card names the binding. */
  reportBucketName: 'STAINLEX_MONITOR_REPORT_BUCKET_NAME',
  /** Cloud Run: the `gs://` path of the state file (D.3). */
  statePath: 'STAINLEX_MONITOR_STATE',
  /** Cloud Run: the `gs://` prefix of the reports (D.3). */
  reportPrefix: 'STAINLEX_MONITOR_REPORTS',
  /** Every runner: where the run reports it ran from, a location id; unset for `default` (design 2 §7.3). */
  location: 'STAINLEX_MONITOR_LOCATION',
  /** Every runner: the named environment all checks run against; unset for each check's own. */
  environment: 'STAINLEX_MONITOR_ENVIRONMENT',
  /**
   * Every runner: where the run history is kept, as `--history` is on the CLI (M17 appendix §C.1): an
   * `s3://<bucket>/<prefix>` path on Lambda, a `gs://<bucket>/<prefix>` path on Cloud Run, `d1://STAINLEX_MONITOR_DB`
   * on Workers for the D1 binding; unset, no history is kept.
   */
  history: 'STAINLEX_MONITOR_HISTORY',
  /** Workers: the R2 binding that holds the run history (M17 appendix §C.1), instead of `STAINLEX_MONITOR_HISTORY`. */
  historyBucket: 'STAINLEX_MONITOR_HISTORY_BUCKET',
  /**
   * Every runner that keeps history in an `s3://` store: the S3-compatible endpoint (an R2 bucket, MinIO) the S3 client
   * sends to (M17 design 2 §7.4, G-21); unset, the client keeps the default AWS endpoint. The user's URL, never a default.
   */
  s3Endpoint: 'STAINLEX_MONITOR_S3_ENDPOINT',
  /**
   * With `s3Endpoint`: the store's access key id. Lambda reserves `AWS_ACCESS_KEY_ID` (the function role's), so the store's
   * own keys have names of their own; both unset, the client uses the environment's AWS credentials. UNCONFIRMED name.
   */
  s3AccessKeyId: 'STAINLEX_MONITOR_S3_ACCESS_KEY_ID',
  /** With `s3Endpoint`: the store's secret access key, paired with `s3AccessKeyId`. UNCONFIRMED name. */
  s3SecretAccessKey: 'STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY',
  /** The region requests to the `s3://` store are signed for; unset, the AWS SDK finds it, as in `AWS_REGION`. */
  s3Region: 'STAINLEX_MONITOR_S3_REGION',
  /**
   * Every runner: the prefix the dashboard site is rewritten under after each run, as `--dashboard` is on the CLI
   * (M17 design §4.7): the report store's own form of a path (an `s3://`, `gs://` or `r2://` prefix); unset, no
   * dashboard is written. It reads the run history, so it takes effect only with one.
   */
  dashboard: 'STAINLEX_MONITOR_DASHBOARD',
  /**
   * Lambda and Workers: `true` leaves response excerpts out of the dashboard pages, as `--no-excerpts` does on the CLI;
   * unset, empty or `false` keeps them (F50, task 1710). UNCONFIRMED name.
   */
  noExcerpts: 'STAINLEX_MONITOR_NO_EXCERPTS',
} as const;
