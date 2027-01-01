import type { IF40Language } from './i-f40-language.js';
import type { IF40Repositories } from './i-f40-repositories.js';

/** The F40 acceptance's repositories and the released action, all under one temporary root (M6 task 596). */
export interface IF40Workspace extends IF40Repositories {
  /** The temporary root, outside the repository, so no `node_modules` above it can be found. */
  readonly root: string;
  /** The bare repository that stands in for `stainlexhq/stainlex`, with the released action. */
  readonly actionRemote: string;
  /** A depth-1 clone of the action's release tag. */
  readonly action: string;
  /**
   * The runner's temporary directory (`RUNNER_TEMP`), whose `stainlex-toolchain/` holds links to the
   * check toolchain packages in `node_modules` and the released project's `package-lock.json`, as a
   * finished `npm ci` by the action would leave it.
   */
  readonly runnerTemp: string;
  /** The language of the SDK, whose tools every run finds through its variables. */
  readonly language: IF40Language;
}
