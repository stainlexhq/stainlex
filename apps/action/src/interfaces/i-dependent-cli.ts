/** The CLI built on the Go SDK a release run is in, from `targets.cli` (F30, M10 task 833). */
export interface IDependentCli {
  /** Its resolved `production_repo`, or `null` when none is set. */
  readonly productionRepo: string | null;
  /** `options.go_sdk_version`, which keeps the CLI at one version of the Go SDK, or `null`. */
  readonly pinnedSdkVersion: string | null;
}
