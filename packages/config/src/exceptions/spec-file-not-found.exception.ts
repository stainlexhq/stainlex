import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when there is no OpenAPI spec to read: discovery found none (no `--spec`, no
 * `openapi_spec` in a workspace file, and no `openapi.yml` or `openapi.json` in the current
 * directory), or `workspace init` was given a `--spec` that does not exist.
 *
 * @remarks
 * Exit `2`, invalid usage, the same as `ConfigFileNotFoundException`: stainlex was run in a place
 * with no spec, or pointed at one that is not there, and with no spec there is nothing to build. A
 * spec that `lint` or `build` is pointed at but that is missing is a different case, reported by
 * the spec loader as a Fatal `OpenAPISpecFatalError`.
 */
export class SpecFileNotFoundException extends DomainException {
  readonly code = 'specFileNotFound';

  readonly exitCode = 2;

  /**
   * @param searched - the directory searched without a match, or the named spec that does not exist.
   * @param isNamedSpec - whether `searched` is a spec `--spec` named rather than a directory.
   */
  constructor(
    readonly searched: string,
    isNamedSpec = false,
  ) {
    super(
      isNamedSpec
        ? `No OpenAPI spec at ${searched}. Name an existing one with --spec.`
        : `No OpenAPI spec found from ${searched}. Name one with --spec, set openapi_spec in .stainlex/workspace.json, or add openapi.yml or openapi.json.`,
      [searched],
    );
  }
}
