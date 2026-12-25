/**
 * `fern/fern.config.json`, as far as the importer reads it
 * (https://buildwithfern.com/learn/sdks/current/overview/project-structure, retrieved 2026-12-24).
 */
export interface IFernConfigJson {
  /** `organization`: the Fern organization slug; the pinned private-gpt file holds `privategpt`. */
  organization: string | null;
  /** `version`: the pinned Fern CLI version, which pins Fern and not stainlex. */
  version: string | null;
}
