/**
 * The object form of `targets.typescript.publish.jsr` (F39): the package's name on JSR, and how the JSR publish
 * workflow authenticates and the GitHub environment it runs in.
 */
export interface IJsrPublishConfig {
  /** The name on JSR, `@scope/name`. Required by the config reference; absent means the npm `package_name`. */
  readonly package_name?: string;
  /** Publishes with a `JSR_TOKEN` secret. Absent or `false` means trusted (OIDC) publishing, JSR's default. */
  readonly use_access_token?: boolean;
  /** The GitHub environment the publish job runs in. */
  readonly release_environment?: string;
}
