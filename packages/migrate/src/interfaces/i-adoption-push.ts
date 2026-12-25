import type { IReviewRequest } from '@stainlex/repo';

/**
 * What `stainlex adopt --push` published (M7 design §3.3 step 9).
 */
export interface IAdoptionPush {
  /** Where it pushed: `git remote get-url --push origin` in the adopted repository, made absolute when it is a relative local path, without the credentials a URL may hold. */
  remoteUrl: string;
  /** The branches pushed, in one atomic fast-forward push, in push order. */
  pushedBranches: readonly string[];
  /**
   * The adoption PR from `stainlex/adopt` into the integrated branch; `null` on a conflict, whose
   * one review the caller opens through `AdoptionIntegrationService.requestConflictReview`.
   */
  reviewRequest: IReviewRequest | null;
}
