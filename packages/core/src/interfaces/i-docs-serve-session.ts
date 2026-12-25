import type { ILaunchedProcess } from '@stainlex/mock-server';

import type { IDocsServeListener } from './i-docs-serve-listener.js';

/** One run of `stainlex docs`, as it changes (M20 task 1555). */
export interface IDocsServeSession {
  /** Hears the builds, the faults and the server. */
  readonly listener: IDocsServeListener;
  /** Aborted, with the reason as an exception, when the run ends by a failure of its own. */
  readonly failure: AbortController;
  /** Aborted when the run ends, by a failure or by the caller. */
  readonly signal: AbortSignal;
  /** The site's absolute path, from the last build that wrote it. */
  sitePath: string;
  /** Whether a build has been reported. */
  hasBuilt: boolean;
  /** The dev server; `null` until a build has written the site. */
  server: ILaunchedProcess | null;
}
