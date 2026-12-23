import type { IDiffRequest } from '../interfaces/i-diff-request.js';
import type { IPreviewOutcome } from '../interfaces/i-preview-outcome.js';
import type { IPreviewParts } from '../interfaces/i-preview-parts.js';
import type { IPreviewRequest } from '../interfaces/i-preview-request.js';

/**
 * Runs `stainlex preview` (F40, F42): the preview mode's report for the working tree, offline.
 *
 * @remarks
 * - It is `diff --breaking` of the base against the working tree (the same pipeline, so F41's
 *   result is that command's, byte for byte), plus the diagnostics delta of the two builds.
 * - With no base the merge base of `HEAD` and the release branch is used, as `PreviewBaseService`
 *   finds it (the config's `publish.release.branch`, then `origin/HEAD`, else a typed refusal).
 * - The diff's own side builds run with `--fail-on never`, so the introduced findings are judged
 *   here: the run fails when the diff does or when an introduced finding is at or above `--fail-on`.
 * - Nothing here reads the clock or randomness (P3).
 */
export class PreviewService {
  /**
   * @param parts - the diff, the base resolution, the delta and the `--fail-on` policy.
   */
  constructor(private readonly parts: IPreviewParts) {}

  /**
   * Previews the working tree against a base.
   *
   * @param request - the base, if named, and the run's inputs and threshold.
   * @returns the diff, the delta and whether the run failed.
   * @throws PreviewBaseNotFoundException when no base is named and none can be found.
   * @throws DomainException the diff raises deliberately, such as a missing spec.
   */
  async preview(request: IPreviewRequest): Promise<IPreviewOutcome> {
    const { startDirectory, configOverride, specOverrides, isVerbose, allowRemoteRefs, failOn } =
      request;
    const diffRequest: IDiffRequest = {
      startDirectory,
      configOverride,
      specOverrides,
      isVerbose,
      allowRemoteRefs,
      failOn,
      base: request.base ?? (await this.parts.resolveBase(request)),
      head: null,
      isBreaking: true,
      sdkRepository: null,
      isSkippingUnsupported: request.isSkippingUnsupported,
    };
    const diff = await this.parts.diff(diffRequest);
    const delta = this.parts.diagnosticsDeltaService.compare(
      diff.baseBuildDiagnostics,
      diff.headBuildDiagnostics,
    );
    return {
      diff,
      delta,
      isFailing:
        diff.isFailing || this.parts.failOnPolicyService.isFailing(delta.introduced, failOn),
    };
  }
}
