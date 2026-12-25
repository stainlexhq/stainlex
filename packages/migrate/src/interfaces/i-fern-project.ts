import type { IFernSpecSource } from './i-fern-spec-source.js';
import type { IFernTarget } from './i-fern-target.js';

/**
 * Everything the importer takes from a Fern project's config files, with every path absolute.
 */
export interface IFernProject {
  /** The directory of the config file read, absolute and POSIX. */
  configDirectory: string;
  /** The config file read, absolute and POSIX; findings point at it. */
  configFile: string;
  /** `fern.config.json`'s `organization`, or `null`. */
  organization: string | null;
  /** The specs, in file order. */
  specs: readonly IFernSpecSource[];
  /** The targets, in file order. */
  targets: readonly IFernTarget[];
  /** The release reviewers (user names), once each, in file order. */
  reviewers: readonly string[];
}
