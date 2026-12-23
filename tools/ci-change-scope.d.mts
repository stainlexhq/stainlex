/** The branch prefix release-please opens its release PRs from. */
export const releasePleaseBranchPrefix: string;

/** The only files a release PR changes. */
export const releaseOnlyFiles: readonly string[];

/** Whether a change is a release-please release PR touching release files only. */
export function isReleaseOnlyChange(branch: string, changedFiles: readonly string[]): boolean;
