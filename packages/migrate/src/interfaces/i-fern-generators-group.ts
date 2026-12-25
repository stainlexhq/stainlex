import type { IFernGenerator } from './i-fern-generator.js';

/**
 * One `groups.<name>` entry of `generators.yml`: a set of generators `fern generate --group` runs.
 */
export interface IFernGeneratorsGroup {
  /** The group's name. */
  name: string;
  /** `generators[]`, in file order. */
  generators: readonly IFernGenerator[];
}
