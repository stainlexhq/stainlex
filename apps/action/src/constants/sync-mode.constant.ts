/**
 * The branch the spec pull request is opened from. A stainlex choice, UNCONFIRMED: the upstream
 * polling ran in a hosted dashboard, so it has no branch name to follow (F40 "Spec polling").
 */
export const specSyncBranch = 'stainlex/spec-sync';

/** Where, under `dist/`, the generator writes the spec sync workflow. */
export const syncWorkflowPath = 'workflows/stainlex-spec-sync.yml';

/** The commit message and pull request title of a spec update. Stainlex's own wording, UNCONFIRMED. */
export const specSyncTitle = 'chore: update the OpenAPI spec';

/** How long the spec URL may take to answer before the run fails, in milliseconds. A stainlex choice, UNCONFIRMED. */
export const specFetchTimeoutMs = 30_000;

/**
 * The inputs sync mode uses beyond `sharedModeInputs`; every other honoured input that is set
 * raises `Action/InputNotUsed` (P1).
 */
export const syncModeInputs: readonly string[] = [
  'spec_url',
  'oas_path',
  'branch',
  'commit_message',
  'github_token',
];

/** The variable GitHub sets to the `owner/repository` that runs the workflow. UNCONFIRMED: not a pinned read. */
export const repositoryVariable = 'GITHUB_REPOSITORY';

/** The variable GitHub sets to the REST API's base URL. UNCONFIRMED: not a pinned read. */
export const apiUrlVariable = 'GITHUB_API_URL';

/** The variable GitHub sets to the workflow's token when a step passes it. UNCONFIRMED: not a pinned read. */
export const tokenVariable = 'GITHUB_TOKEN';
