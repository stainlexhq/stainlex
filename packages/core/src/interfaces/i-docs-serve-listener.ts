import type { IBuildOutcome } from './i-build-outcome.js';

/** What `stainlex docs` hears while it runs (M20 task 1555). */
export interface IDocsServeListener {
  /**
   * Receives each build of the site, the first included.
   *
   * @param outcome - the build. With no written target the site is as it was.
   */
  onBuild(outcome: IBuildOutcome): void;
  /**
   * Receives a failure that ends nothing: a build that threw, or a file that cannot be watched.
   *
   * @param error - what failed.
   */
  onFault(error: unknown): void;
  /**
   * Receives what the dev server prints, as it arrives.
   *
   * @param text - the text.
   */
  onServerOutput(text: string): void;
}
