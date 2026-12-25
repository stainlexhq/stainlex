/**
 * The inputs release mode uses beyond `sharedModeInputs`; every other honoured input that is set
 * raises `Action/InputNotUsed` (P1). `config_path` names the `stainless.yml` the SDK repository's
 * release settings come from; `github_token` opens the release PR and creates the release; `cli_path` is the checkout of
 * the CLI a Go SDK release raises (M10 task 833).
 */
export const releaseModeInputs: readonly string[] = ['config_path', 'github_token', 'cli_path'];

/** The variable GitHub sets to the server's web address. UNCONFIRMED: not a pinned read. */
export const serverUrlVariable = 'GITHUB_SERVER_URL';

/** The web address used when `GITHUB_SERVER_URL` is unset. UNCONFIRMED: not a pinned read. */
export const defaultServerUrl = 'https://github.com';

/**
 * The media type every release asset is uploaded with. A stainlex choice, UNCONFIRMED: the config
 * names no type, and `release_assets` entries are often archives of several kinds.
 */
export const releaseAssetContentType = 'application/octet-stream';

/** The `pull_request` webhook action of a merged or closed PR (`webhook-pull-request-closed`, e4d3628f). */
export const pullRequestClosedAction = 'closed';

/** The `pull_request` webhook action of an edited PR (`webhook-pull-request-edited`, e4d3628f). */
export const pullRequestEditedAction = 'edited';
