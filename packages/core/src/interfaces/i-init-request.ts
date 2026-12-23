import type { IBuildRequest } from './i-build-request.js';

/**
 * What a front end asks `init` to do.
 *
 * @remarks
 * It extends the build request: the start directory is where `init` writes, `specOverrides` names the
 * spec (one at most), and `failOn` and `allowRemoteRefs` apply to the diagnostic pass that follows.
 * `configOverride` is not read: `init` writes a config, it does not load one.
 */
export interface IInitRequest extends IBuildRequest {
  /** The `--org` value, or `null` to take the spec's `info.title`. */
  org: string | null;
  /**
   * `init --target <t>...`: the targets the config enables, each with its `output_path`; absent or
   * empty for TypeScript only (`initTargets`). A name with no registered writer is refused with
   * `targetSelectionInvalid` before anything is written. Stainlex's own option, UNCONFIRMED against
   * Stainless.
   */
  targets?: readonly string[];
}
