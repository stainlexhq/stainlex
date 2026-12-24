import type { IFernSpecSource } from './i-fern-spec-source.js';
import type { IFernTarget } from './i-fern-target.js';

/**
 * What one Fern config file maps to: the specs, the targets and the release reviewers.
 */
export interface IFernProjectParts {
  /** The specs, in file order. */
  specs: readonly IFernSpecSource[];
  /** The targets, in file order. */
  targets: readonly IFernTarget[];
  /** The release reviewers (user names), once each. */
  reviewers: readonly string[];
}
