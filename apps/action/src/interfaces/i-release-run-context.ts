import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { IReleaseForgeHost } from './i-release-forge-host.js';
import type { IReleaseTarget } from './i-release-target.js';

/** What one release run resolved before it acts: the repository, its target, the forge and the collector. */
export interface IReleaseRunContext {
  /** The checkout's root. */
  readonly repositoryPath: string;
  /** The repository's web address, with no trailing slash, for the changelog's links. */
  readonly repositoryUrl: string;
  /** The repository's release settings. */
  readonly target: IReleaseTarget;
  /** The checkout of the CLI's repository, from `cli_path`, or `null` (M10 task 833). */
  readonly cliPath: string | null;
  /** The forge that holds the release PR and the release. */
  readonly host: IReleaseForgeHost;
  /** Receives every finding of the run. */
  readonly collector: DiagnosticCollector;
}
