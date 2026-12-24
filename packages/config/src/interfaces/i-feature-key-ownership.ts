/**
 * One feature's row of the generated key-ownership constant: every key pattern it owns.
 *
 * @remarks
 * Grouped by feature so the generated file stays one line per feature and inside the size budget;
 * `KeyOwnershipRegistryService` flattens it into `IKeyOwnershipEntry` items.
 */
export interface IFeatureKeyOwnership {
  /** The feature id, for example `F13`. */
  feature: string;
  /** The phase the feature ships in. */
  phase: number;
  /** Every `stainless.yml` key pattern the feature owns (origin `stainless`), in its front-matter order. */
  keyPatterns: readonly string[];
  /** Every stainlex-only key pattern the feature owns (origin `stainlex`); absent when it owns none. */
  stainlexKeyPatterns?: readonly string[];
}
