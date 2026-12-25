import type { ICliTargetConfig } from './i-cli-target-config.js';
import type { IGoTargetConfig } from './i-go-target-config.js';
import type { IOpenApiTargetConfig } from './i-openapi-target-config.js';
import type { IPythonTargetConfig } from './i-python-target-config.js';
import type { ISkippableTargetConfig } from './i-skippable-target-config.js';
import type { ITypeScriptTargetConfig } from './i-typescript-target-config.js';

/**
 * The `targets` section of `stainless.yml`, as far as stainlex models it.
 *
 * @remarks
 * Every documented target name is listed, because `skip` is honoured on each of them (F20). Only
 * the targets with a writer model more than `skip`. Any other key is still accepted by the schema
 * and is reported by `UnhonouredKeyReportService`, never rejected.
 */
export interface ITargetsConfig {
  /** The TypeScript target. */
  readonly typescript?: ITypeScriptTargetConfig;
  /** The Python target. */
  readonly python?: IPythonTargetConfig;
  /**
   * The deprecated Node target. Typed as TypeScript's, because it is read as `targets.typescript`
   * (F21): config validation renames it before anything else reads the config.
   */
  readonly node?: ITypeScriptTargetConfig;
  /** The Go target. */
  readonly go?: IGoTargetConfig;
  /** The Java target. */
  readonly java?: ISkippableTargetConfig;
  /** The Kotlin target. */
  readonly kotlin?: ISkippableTargetConfig;
  /** The Ruby target. */
  readonly ruby?: ISkippableTargetConfig;
  /** The PHP target. */
  readonly php?: ISkippableTargetConfig;
  /** The C# target. */
  readonly csharp?: ISkippableTargetConfig;
  /** The Terraform target. */
  readonly terraform?: ISkippableTargetConfig;
  /** The CLI target (F30). */
  readonly cli?: ICliTargetConfig;
  /** The OpenAPI target (F32). */
  readonly openapi?: IOpenApiTargetConfig;
  /** The docs site, a stainlex-only target that takes only the keys every target shares (F45, M20 D226). */
  readonly docs?: ISkippableTargetConfig;
  /** The SQL target. */
  readonly sql?: ISkippableTargetConfig;
}
