import type { IProcessLauncher } from '@stainlex/mock-server';

import type { LintWatchService } from '../services/lint-watch.service.js';
import type { IBuildOutcome } from './i-build-outcome.js';
import type { IBuildRequest } from './i-build-request.js';
import type { ILintWithInputs } from './i-lint-with-inputs.js';
import type { IWatchRun } from './i-watch-run.js';

/** The collaborators of `DocsServeService`. */
export interface IDocsServeParts {
  /** Builds the targets a request selects, the docs target included while it is a preview. */
  readonly build: (request: IBuildRequest) => Promise<ILintWithInputs>;
  /**
   * Creates the watch that runs a build once and after every change to the files it read.
   *
   * @param run - one build.
   */
  readonly createWatch: (
    run: (request: IBuildRequest) => Promise<IWatchRun<IBuildOutcome>>,
  ) => LintWatchService<IBuildOutcome>;
  /** Starts the dev server through the one child-process service, so an interrupt reaches it. */
  readonly processLauncher: IProcessLauncher;
  /**
   * Explains why the packages of the site can be missing although an install ran.
   *
   * @param sitePath - the site's absolute path.
   * @returns what to do before the next install; empty when nothing explains it.
   */
  readonly explainMissingAstro: (sitePath: string) => Promise<string>;
  /** Whether the docs target is still a preview, which `build` leaves out (ruling R61). */
  readonly isPreview: boolean;
}
