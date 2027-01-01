/** The tag of the action that is released together with the generated files. */
export const actionTag: string;

/** Where a clone of the published action comes from. */
export const publishedRepositoryUrl: string;

/** The first line of every file the action ships for a user's repository. */
export const shippedFileHeader: string;

/** How a workflow names one sub-action of the published action: the value of `uses:`. */
export function renderActionReference(mode: string): string;

/** Puts the tag into a committed template. */
export function fillActionTag(template: string): string;
