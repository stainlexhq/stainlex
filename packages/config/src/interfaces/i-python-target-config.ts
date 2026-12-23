import type { IPythonOptionsConfig } from './i-python-options-config.js';
import type { IPythonPublishConfig } from './i-python-publish-config.js';
import type { ISkippableTargetConfig } from './i-skippable-target-config.js';

/**
 * The `targets.python` section of `stainless.yml`: the key edition resolution reads, `skip`, and
 * the package and options the Python SDK model reads (F22).
 */
export interface IPythonTargetConfig extends ISkippableTargetConfig {
  /** The Python target edition, `python.<YYYY-MM-DD>`. */
  readonly edition?: string;
  /** The import name. */
  readonly package_name?: string;
  /** The distribution name `pip install` takes. */
  readonly project_name?: string;
  /**
   * The name the README heading and its first sentence use, as written (F34, H `README.md:1,6`);
   * `honcho-ai` gives `# honcho-ai API library`.
   */
  readonly readme_title?: string;
  /** Where the SDK is published (F39). */
  readonly publish?: IPythonPublishConfig;
  /** The Python options. */
  readonly options?: IPythonOptionsConfig;
}
