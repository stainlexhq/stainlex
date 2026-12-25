import type { IOutputFile } from '@stainlex/writer-kit';

/** What a release of the Go SDK changes in its CLI (F38, M10 task 833). */
export interface ICliDependencyBump {
  /** `go.mod` and `go.sum` at the new version; none when there is nothing to do, or `problem` says why not. */
  readonly files: readonly IOutputFile[];
  /** The commit's title. */
  readonly commitTitle: string;
  /** Why the CLI cannot take the release as it stands, ending without a full stop, or `null`. */
  readonly problem: string | null;
}
