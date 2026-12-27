import type { IFernGeneratorsGroup } from './i-fern-generators-group.js';
import type { IFernGeneratorsSpec } from './i-fern-generators-spec.js';
import type { IFernReviewers } from './i-fern-reviewers.js';

/**
 * `generators.yml`, the legacy SDK config, as far as the importer reads it
 * (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml, retrieved 2026-12-24).
 */
export interface IFernGeneratorsFile {
  /** `api.specs[]`, in file order. */
  specs: readonly IFernGeneratorsSpec[];
  /** `groups`, in file order. */
  groups: readonly IFernGeneratorsGroup[];
  /** The top-level `reviewers`. */
  reviewers: IFernReviewers;
}
