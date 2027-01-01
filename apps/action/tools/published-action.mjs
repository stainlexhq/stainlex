// Where the action is published (F40, rulings of 2027-01-01), for every workflow the action ships.
//
// `tools/release/publish-action.sh` commits `dist/` as the root of the branch `action-dist` of stainlex's own
// repository and tags it `action-v<version>` with the version of the release, which is the CLI's. A generated
// workflow names that tag, so its action never changes under it. `action-v<major>` moves with each release, for
// a user who writes it by hand.

import { stainlexVersion } from '../../../packages/core/src/constants/stainlex-version.constant.ts';

/** The repository that holds the action. */
const publishedRepository = 'stainlexhq/stainlex';

/** The tag of the action that is released together with these files. */
export const actionTag = `action-v${stainlexVersion}`;

/** Where a clone of the published action comes from, for a CI that is not GitHub's. */
export const publishedRepositoryUrl = `https://github.com/${publishedRepository}.git`;

/** The first line of every file the action ships for a user's repository. */
export const shippedFileHeader = `# Written by stainlex ${stainlexVersion}: https://github.com/${publishedRepository}`;

/** What a committed template writes in place of {@link actionTag}. */
const actionTagToken = '{{action-tag}}';

/**
 * How a workflow names one sub-action of the published action.
 *
 * @param {string} mode the sub-action's directory
 * @returns {string} the value of `uses:`
 */
export function renderActionReference(mode) {
  return `${publishedRepository}/${mode}@${actionTag}`;
}

/**
 * Puts the tag into a committed template.
 *
 * @param {string} template the template's text
 * @returns {string} the workflow's text
 * @throws {Error} when the template names no published action
 */
export function fillActionTag(template) {
  if (!template.includes(actionTagToken)) {
    throw new Error(`The template has no ${actionTagToken}.`);
  }
  return template.replaceAll(actionTagToken, actionTag);
}
