/**
 * One model a resource declares (`resources.*.models.*`, F7, F45).
 */
export interface ISdkJsonModel {
  /** Always `model`. */
  kind: 'model';
  /** The config's model key, for example `account`, else the type name. */
  name: string;
  /**
   * Its name, as a heading (docs-ui lists every node's `title`, docs-platform
   * `packages/docs-ui/src/routing.ts:203@5ae2b1f`; UNCONFIRMED: Stainless's wording). The type name.
   */
  title: string;
  /** `(resource) <path> > (model) <name>` (E-16). */
  stainlessPath: string;
  /** Whether the config does not declare it: an `x-stainless-model` or shared inline schema (UNCONFIRMED). */
  isImplicit: boolean;
  /** The JSON pointer of its schema, `''` for an alias model, which has none (U-9). */
  oasRef: string;
}
