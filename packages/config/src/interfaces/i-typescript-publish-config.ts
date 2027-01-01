import type { IJsrPublishConfig } from './i-jsr-publish-config.js';
import type { INpmPublishConfig } from './i-npm-publish-config.js';
import type { ISharedPublishConfig } from './i-shared-publish-config.js';

/**
 * The `targets.typescript.publish` section of `stainless.yml`, as far as the publish workflows read
 * it (F39, M6 task 579).
 */
export interface ITypeScriptPublishConfig extends ISharedPublishConfig {
  /** Publishes to npm: `true`, `false`, or the object form with its auth method and environment. */
  readonly npm?: boolean | INpmPublishConfig;
  /** Publishes to JSR: `true`, `false`, or the object form with its name, auth method and environment. */
  readonly jsr?: boolean | IJsrPublishConfig;
}
