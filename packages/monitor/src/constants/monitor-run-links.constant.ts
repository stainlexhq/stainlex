/**
 * The CI variables `monitor run` reads from the environment core passes in, to link the Slack card to the run and to
 * the check files (F48, the 2026-12-11 card layout and "View full run" notes).
 *
 * @remarks
 * Names only, from GitHub Actions' "Variables reference" (default environment variables,
 * https://docs.github.com/en/actions/reference/workflows-and-actions/variables).
 */
export const githubRunVariables = {
  /** `true` inside a GitHub Actions job. */
  isActions: 'GITHUB_ACTIONS',
  /** The server's origin, such as `https://github.com`. */
  serverUrl: 'GITHUB_SERVER_URL',
  /** `owner/repo`. */
  repository: 'GITHUB_REPOSITORY',
  /** The workflow run's id; the run page lists its artifacts. */
  runId: 'GITHUB_RUN_ID',
  /** The commit the run checked out. */
  commitSha: 'GITHUB_SHA',
  /** The checkout's directory: the repository root the Edit check link's path is relative to. */
  workspace: 'GITHUB_WORKSPACE',
} as const;

/**
 * GitLab CI's counterparts of {@link githubRunVariables}: names only, from GitLab's "Predefined CI/CD variables
 * reference" (https://docs.gitlab.com/ci/variables/predefined_variables/).
 */
export const gitlabRunVariables = {
  /** `true` inside a GitLab CI job. */
  isCi: 'GITLAB_CI',
  /** The job's page; `<url>/artifacts/browse` lists its artifacts. */
  jobUrl: 'CI_JOB_URL',
  /** The project's page. */
  projectUrl: 'CI_PROJECT_URL',
  /** The commit the job checked out. */
  commitSha: 'CI_COMMIT_SHA',
  /** The checkout's directory: the repository root the Edit check link's path is relative to. */
  projectDirectory: 'CI_PROJECT_DIR',
} as const;

/** The variables, in order, whose value names the host outside CI (the daemon's runner label). */
export const hostLabelVariables: readonly string[] = ['HOSTNAME', 'COMPUTERNAME'];

/**
 * The Slack card's and the HTML report's `Runner` value for each runner; the serverless runners' entries pass theirs
 * as `runnerLabel` (M16 design §10).
 */
export const runnerLabels = {
  github: 'GitHub Actions',
  gitlab: 'GitLab CI',
  awsLambda: 'AWS Lambda',
  cloudflareWorkers: 'Cloudflare Workers',
  gcpCloudRun: 'Google Cloud Run',
  /** Outside CI, when no host variable is set. */
  unknownHost: 'local',
} as const;

/** The value of a CI flag variable that is on. */
export const ciFlagOn = 'true';

/** Why a route's result is `notSent` (appendix C.2's `reason`). */
export const notSentReasons = {
  notNotifying: 'not sent: --no-notify',
  nothingToReport: 'not sent: no check routed here called for a message',
  channelUnavailable: 'not sent: this runtime has no adapter for the channel kind',
} as const;
