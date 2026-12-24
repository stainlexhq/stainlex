import type { IPythonHttpLimitsModel } from './i-python-http-limits-model.js';
import type { IConfiguredTargetModel } from './i-configured-target-model.js';

/**
 * The Python target's package and options, from `targets.python` and `client_settings.python`
 * (F22).
 *
 * @remarks
 * Every option is filled only from the config: a key the config leaves out is absent, never given
 * a default. Built whenever `targets.python` is present and not skipped. The defaults that tasks 307 (`python_version_range`) and 311 settle are the Python
 * writer's to apply once they are settled; this model never invents a Stainless default.
 * `packageName` is `targets.python.package_name`, and `target` is `python`.
 */
export interface IPythonTargetModel extends IConfiguredTargetModel {
  /**
   * The customer repo, `targets.python.production_repo` (`org/repo`, `org/repo#branch`, or `null` for a
   * config that sets it to null), which the resource wrappers' docstrings link to (task 432-M). A bare
   * `repo[#branch]` is filed under `organization.github_org` (task 1374, F37).
   */
  productionRepo?: string | null;
  /**
   * The repository `productionRepo` names, without its `#branch`: `org/repo`, or `null` when it names
   * none. Resolved here through the config's one rule (`resolveRepositorySlug`, R44, R56), so the
   * target writer reads it from the model and never from the config.
   */
  repositorySlug?: string | null;
  /** The distribution name `pip install` takes: `targets.python.project_name`. */
  projectName?: string;
  /**
   * Whether uv builds the package rather than Rye: `options.use_uv`, else `true` on edition
   * `python.2025-11-20` or later (F39: PyPI trusted publishing needs it).
   */
  useUv?: boolean;
  /** Whether the eager iterable type is generated: `options.use_eager_iterables`. */
  useEagerIterables?: boolean;
  /** The supported Python versions, as `requires-python` is written: `options.python_version_range`. */
  pythonVersionRange?: string;
  /** The name of the WebSocket extra: `options.websockets_extra_name`. */
  websocketsExtraName?: string;
  /** The name of the Standard Webhooks extra: `options.standardwebhooks_extra_name`. */
  standardwebhooksExtraName?: string;
  /** The PyPI trove classifier for the licence: `settings.python.license_classifier`. */
  licenseClassifier?: string;
  /** The HTTP client's connection limits: `client_settings.python.default_http_limits`. */
  defaultHttpLimits?: IPythonHttpLimitsModel;
}
