import type { IOutputFile } from '@stainlex/writer-kit';

import type { CliBumpObstacle } from '../enums/cli-bump-obstacle.enum.js';

/** What a release of the Go SDK changes in its CLI (F38, M10 task 833). */
export interface ICliDependencyBump {
  /** `go.mod` and `go.sum` at the new version; none when there is nothing to do, or `obstacle` says why not. */
  readonly files: readonly IOutputFile[];
  /** The commit's title. */
  readonly commitTitle: string;
  /** Why the CLI does not take the release, or `null`. */
  readonly obstacle: CliBumpObstacle | null;
}
