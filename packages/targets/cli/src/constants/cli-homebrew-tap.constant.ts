import type { ICliTargetModel } from '@stainlex/sdk-model';

import { cliTarget } from './cli-target.constant.js';

/** A repository as a Homebrew tap is named: `owner/repository`, with no address and no `#branch`. */
const tapRepositoryPattern = /^[\w-]+\/[\w.-]+$/u;

/** The key that names the Homebrew tap. */
export const homebrewTapKey = `targets.${cliTarget}.publish.homebrew.tap_repo`;

/**
 * Says what is wrong with the tap a CLI's Homebrew cask is pushed to (M10 task 820).
 *
 * @param cliTargetModel - the CLI target, or `null` when `targets.cli` is absent.
 * @returns the end of a sentence that starts with the key, or `null` when no cask is published or the tap is a repository.
 */
export const findHomebrewTapProblem = (cliTargetModel: ICliTargetModel | null): string | null => {
  const homebrew = cliTargetModel?.publish?.homebrew ?? null;
  if (cliTargetModel === null || homebrew === null) {
    return null;
  }
  const { homebrewTapRepo: tap } = cliTargetModel;
  if (tap === null) {
    return 'is not set';
  }
  return tapRepositoryPattern.test(tap) ? null : `is '${tap}'`;
};
