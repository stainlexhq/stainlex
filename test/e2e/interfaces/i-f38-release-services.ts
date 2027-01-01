import type { ConventionalCommitService } from '../../../packages/release/src/services/conventional-commit.service.js';
import type { ImplicitVersionFilesService } from '../../../packages/release/src/services/implicit-version-files.service.js';
import type { ReleaseBreakDetectionService } from '../../../packages/release/src/services/release-break-detection.service.js';
import type { ReleaseManifestService } from '../../../packages/release/src/services/release-manifest.service.js';
import type { ReleasePublicationService } from '../../../packages/release/src/services/release-publication.service.js';
import type { ReleasePullRequestService } from '../../../packages/release/src/services/release-pull-request.service.js';

/** The release services the F38 suite drives, wired to the scripted GitHub API and real git (task 578). */
export interface IF38ReleaseServices {
  /** Plans and publishes the release PR. */
  readonly pullRequests: ReleasePullRequestService;
  /** Tags and releases a merged release PR. */
  readonly publication: ReleasePublicationService;
  /** Lists the commits on `next` since the release tag. */
  readonly commits: ConventionalCommitService;
  /** Detects the breaks between the release tag and `next`. */
  readonly breaks: ReleaseBreakDetectionService;
  /** Reads `.release-please-manifest.json`. */
  readonly manifests: ReleaseManifestService;
  /** Names the files a release reads and bumps with no `extra-files` entry. */
  readonly implicitFiles: ImplicitVersionFilesService;
}
