/**
 * The flags of `stainlex diff`, as commander parses them (F41, F42). `<base>` and `[head]` are its
 * arguments.
 */
export interface IDiffCommandOptions {
  /** `--breaking`: raise `Breaking/*` diagnostics and run the baseline compile check; `false` when not given. */
  breaking: boolean;
  /** `--sdk-repo <dir>`: the SDK repository whose baseline tests the compile check uses; absent for the base build's own tests. */
  sdkRepo?: string;
  /** `--offline`: use only check environments already in the cache and install nothing; `false` when not given. */
  offline: boolean;
}
