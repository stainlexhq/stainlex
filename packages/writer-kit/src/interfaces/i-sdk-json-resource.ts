import type { ISdkJsonMethod } from './i-sdk-json-method.js';
import type { ISdkJsonModel } from './i-sdk-json-model.js';

/**
 * One resource, its methods, models and sub-resources (`resources.*`, F45, E-16, E-18).
 *
 * @remarks
 * docs-ui walks `methods`, `models` and `subresources` (docs-platform
 * `packages/docs-ui/src/routing.ts:151-171@5ae2b1f`). Every map is in model order (P3).
 */
export interface ISdkJsonResource {
  /** Always `resource`. */
  kind: 'resource';
  /** The config's resource name, for example `accounts`, `$client` or `$shared`. */
  name: string;
  /** The name in title words (UNCONFIRMED: Stainless's wording). */
  title: string;
  /** `(resource) <dotted path>` (E-16). */
  stainlessPath: string;
  /** The config key path, for example `resources.accounts.subresources.cards` (U-9). */
  configRef: string;
  /** Its documented methods, keyed by name. */
  methods: Readonly<Record<string, ISdkJsonMethod>>;
  /** The models it declares, keyed by name. */
  models: Readonly<Record<string, ISdkJsonModel>>;
  /**
   * Its documented sub-resources, keyed by name; `{}` when it has none, never absent: docs-ui reads
   * it unguarded (`isResourceEmpty`, docs-platform `packages/docs-ui/src/utils.ts:34-39@5ae2b1f`).
   */
  subresources: Readonly<Record<string, ISdkJsonResource>>;
}
