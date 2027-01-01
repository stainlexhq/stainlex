import type { RegistryAuthMethod } from '../enums/registry-auth-method.enum.js';

/**
 * One registry a target's package is published to, from `targets.<target>.publish.<registry>`
 * (F39, M6 task 579).
 */
export interface IRegistryPublishingModel {
  /** The registry, for example `npm` (`npmRegistry`). */
  registry: string;
  /** The package's name on this registry, where it has one of its own (JSR's `package_name`); absent elsewhere. */
  packageName?: string;
  /** Trusted publishing or a token: `auth_method`, `access-token` when absent. */
  authMethod: RegistryAuthMethod;
  /** The GitHub environment the publish job runs in: `release_environment`, or `null`. */
  releaseEnvironment: string | null;
}
