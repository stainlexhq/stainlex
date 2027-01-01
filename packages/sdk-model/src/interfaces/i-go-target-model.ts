import type { IConfiguredTargetModel } from './i-configured-target-model.js';
import type { IGoOptionsModel } from './i-go-options-model.js';

/**
 * The Go target's package and options, from `targets.go` (F23).
 *
 * @remarks
 * Built whenever `targets.go` is present and not skipped. Every field is filled only from the
 * config, except `nullableMapItems` and `defaultRequestTimeout`, which the Go edition defaults; no other
 * default is applied here. `target` is `go`, and `packageName` is `targets.go.package_name`.
 */
export interface IGoTargetModel extends IConfiguredTargetModel, IGoOptionsModel {
  /**
   * The module path: `targets.go.module_path`, which the Go docs show and the config reference does
   * not define (UNCONFIRMED).
   */
  modulePath?: string;
  /**
   * The customer repo, `targets.go.production_repo` (`org/repo`, `org/repo#branch`, or `null` for a
   * target with no repo yet), which the module path is derived from when none is set. A bare
   * `repo[#branch]` is filed under `organization.github_org` (task 1374, F37).
   */
  productionRepo?: string | null;
  /**
   * The repository `productionRepo` names, without its `#branch`: `org/repo`, or `null` when it names
   * none. Resolved here through the config's one rule (`resolveRepositorySlug`, R44, R56), so the
   * target writer reads it from the model and never from the config.
   */
  repositorySlug?: string | null;
}
